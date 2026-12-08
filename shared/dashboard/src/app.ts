/* Penrook dashboard: the shell (sidebar, tab bar, user menu) around the workspace (workspace.ts). */
import { boot, can, esc, toast, api, confirmDialog, $, target } from './ui.js';
import { icon } from './icons.js';
import { splitter } from './resize.js';
import { SECTIONS, startWorkspace, openUrl, openTab, navigate, setGeneralItems } from './workspace.js';
import type { MenuItem } from './contextmenu.js';
import { contextMenu } from './contextmenu.js';
import { openPalette, setExtraCommands } from './palette.js';

// Re-exported for views that import them from app.js.
export { icon, navigate };

const app = $(document, '#app');

function layout(): void {
    const u = boot.user;
    const initials = (u.name || u.email).split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
    app.innerHTML = `
        <aside class="sidebar" id="sidebar">
            <div class="sidebar-top">
                <a class="logo" href="/dashboard" title="${esc(boot.site.name)}">
                    <img src="/images/brand/penrook-mark.svg" alt="" width="30" height="30">
                    <span>${esc(boot.site.name)}</span>
                </a>
                <button type="button" class="icon-btn collapse-btn" id="collapse-btn" title="Collapse sidebar" aria-label="Collapse sidebar">${icon('sidebar', 18)}</button>
            </div>
            <nav class="nav" aria-label="Dashboard">
                ${SECTIONS.filter((s) => !s.hidden && can(s.ability)).map((s) => `
                    <a href="/dashboard${s.path ? '/' + s.path : ''}" data-section="${s.path}" title="${esc(s.label)}">${icon(s.icon)}<span>${esc(s.label)}</span>
                    ${s.path === 'system' && boot.update_available ? '<span class="dot" title="Update available"></span>' : ''}</a>`).join('')}
            </nav>
            <div class="sidebar-foot">
                <a href="${esc(boot.site.url)}/" target="_blank" rel="noopener" title="View site">${icon('external')}<span>View site</span></a>
                <span class="version">Penrook ${esc(boot.version)}</span>
            </div>
            <div class="sidebar-handle" id="sidebar-handle" aria-label="Resize sidebar"></div>
        </aside>
        <div class="main">
            <header class="tabbar">
                <button class="icon-btn menu-btn" id="menu-btn" aria-label="Menu">${icon('menu', 20)}</button>
                <div class="tabs-strip" id="tabs" role="tablist" aria-label="Open views"></div>
                <button type="button" class="icon-btn" id="new-tab" title="New tab (Alt+T)" aria-label="New tab">${icon('plus', 16)}</button>
                <div class="grow"></div>
                <button type="button" class="palette-btn" id="palette-btn" title="Command palette">${icon('search', 15)}<span>Search or run a command</span><kbd>Ctrl K</kbd></button>
                <button type="button" class="icon-btn" id="fullscreen-btn" title="Full screen (Alt+Enter)" aria-label="Full screen" aria-pressed="false">${icon('fullscreen', 18)}</button>
                <details class="user-menu">
                    <summary aria-label="Account menu"><span class="avatar">${esc(initials)}</span></summary>
                    <div class="menu">
                        <div class="menu-head"><strong>${esc(u.name)}</strong><small>${esc(u.email)} · ${esc(u.role)}</small></div>
                        <div class="theme-switch" role="group" aria-label="Appearance">
                            ${(['light', 'dark', 'system'] as const).map((m) => `<button type="button" data-theme-mode="${m}" class="${themeMode() === m ? 'on' : ''}">${m === 'system' ? 'System' : m === 'light' ? 'Light' : 'Dark'}</button>`).join('')}
                        </div>
                        <a href="/dashboard/account">${icon('account')} My account</a>
                        <button type="button" id="logout">${icon('logout')} Log out</button>
                    </div>
                </details>
            </header>
            <div class="workspace" id="workspace">
                <div class="tab-panels" id="panels"></div>
                <aside class="drawer" id="drawer" hidden aria-label="Side panel"></aside>
                <div class="windows-layer" id="windows"></div>
            </div>
            <div class="winbar" id="winbar" hidden aria-label="Windows"></div>
        </div>`;
    app.removeAttribute('aria-busy');

    const sidebar = $(document, '#sidebar');
    $(document, '#menu-btn').addEventListener('click', () => sidebar.classList.toggle('open'));
    sidebar.addEventListener('click', (e) => { if (target(e).closest('.nav a')) sidebar.classList.remove('open'); });
    $(document, '#logout').addEventListener('click', logout);
    $(document, '#palette-btn').addEventListener('click', openPalette);
    const fsBtn = $<HTMLButtonElement>(document, '#fullscreen-btn');
    if (!document.fullscreenEnabled) fsBtn.hidden = true;
    fsBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => {
        const on = !!document.fullscreenElement;
        fsBtn.innerHTML = icon(on ? 'fullscreen-exit' : 'fullscreen', 18);
        fsBtn.title = (on ? 'Exit full screen' : 'Full screen') + ' (Alt+Enter)';
        fsBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
        fsBtn.setAttribute('aria-pressed', String(on));
    });
    $(document, '.theme-switch').addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-theme-mode]');
        if (b) setThemeMode(b.dataset.themeMode as ThemeMode);
    });
    document.addEventListener('click', (e) => {
        const menu = document.querySelector('.user-menu');
        if (menu?.hasAttribute('open') && (!menu.contains(target(e)) || target(e).closest('.menu a, .menu button:not([data-theme-mode])'))) menu.removeAttribute('open');
    });

    // Sidebar: drag the edge to resize; narrower than 150px snaps to icons only.
    const root = document.documentElement;
    let collapsed = false;
    try { collapsed = localStorage.getItem('penrook-sidebar-collapsed') === '1'; } catch { /* ignore */ }
    const setCollapsed = (on: boolean): void => {
        collapsed = on;
        root.classList.toggle('sidebar-collapsed', on);
        $(document, '#collapse-btn').title = on ? 'Expand sidebar' : 'Collapse sidebar';
        try { localStorage.setItem('penrook-sidebar-collapsed', on ? '1' : '0'); } catch { /* ignore */ }
    };
    setCollapsed(collapsed);
    $(document, '#collapse-btn').addEventListener('click', () => setCollapsed(!collapsed));
    splitter($(document, '#sidebar-handle'), {
        target: root, cssVar: '--sidebar-w', min: 150, max: 420, initial: 236, key: 'penrook-sidebar-width',
        onResize: (size, done) => { if (collapsed && !done) setCollapsed(false); if (done && size <= 150) setCollapsed(true); },
    });
    toggleSidebar = () => setCollapsed(!collapsed);

    // Sidebar entries: open here, in a new tab, in the side panel or in a window.
    contextMenu(sidebar, '.nav a', (a) => {
        const href = a.getAttribute('href') || '/dashboard';
        return [
            { label: 'Open', icon: 'arrow-right', action: () => openUrl(href, 'here') },
            { label: 'Open in new tab', icon: 'tab', hint: 'Ctrl+click', action: () => openUrl(href, 'tab') },
            { label: 'Open in side panel', icon: 'panel-right', action: () => openUrl(href, 'drawer') },
            { label: 'Open in window', icon: 'window', hint: 'Shift+click', action: () => openUrl(href, 'window') },
        ];
    });
    contextMenu(sidebar, '.sidebar-top, .sidebar-foot, .nav', () => [
        { label: collapsed ? 'Expand sidebar' : 'Collapse sidebar', icon: 'sidebar', action: () => setCollapsed(!collapsed) },
    ]);

    startWorkspace({
        strip: $(document, '#tabs'), panels: $(document, '#panels'), drawer: $(document, '#drawer'),
        layer: $(document, '#windows'), winbar: $(document, '#winbar'), newTab: $(document, '#new-tab'),
    });
}

let toggleSidebar: () => void = () => {};

/** Full screen for the whole dashboard (the button in the tab bar, Alt+Enter, the palette). */
function toggleFullscreen(): void {
    if (!document.fullscreenEnabled) return;
    const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    done.catch(() => toast('Full screen is not available here.', 'error'));
}
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    toggleFullscreen();
}, true);

type ThemeMode = 'light' | 'dark' | 'system';

/** Light, dark, or follow the system (saved in this browser; applied early by dashboard.twig). */
function themeMode(): ThemeMode {
    try {
        const t = localStorage.getItem('penrook-theme');
        return t === 'light' || t === 'dark' ? t : 'system';
    } catch { return 'system'; }
}
function setThemeMode(mode: ThemeMode): void {
    try { if (mode === 'system') localStorage.removeItem('penrook-theme'); else localStorage.setItem('penrook-theme', mode); } catch { /* private mode */ }
    if (mode === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', mode);
    document.querySelectorAll<HTMLElement>('[data-theme-mode]').forEach((x) => x.classList.toggle('on', x.dataset.themeMode === mode));
}

async function logout(): Promise<void> {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/logout';
    form.innerHTML = `<input type="hidden" name="_token" value="${esc($<HTMLMetaElement>(document, 'meta[name="csrf-token"]').content)}">`;
    document.body.appendChild(form);
    form.submit();
}

/** "New …" entries shared by the background right-click menu and the palette. */
function createItems(): MenuItem[] {
    const out: MenuItem[] = [];
    if (can('publish_posts') && SECTIONS.some((s) => s.path === 'posts')) out.push({ label: 'New post', icon: 'plus', action: () => openUrl('/dashboard/posts/new', 'drawer') });
    if (can('manage_pages')) out.push({ label: 'New page', icon: 'plus', action: () => openUrl('/dashboard/pages/new', 'drawer') });
    return out;
}

setGeneralItems(() => [
    ...createItems(),
    'sep',
    { label: 'New tab', icon: 'tab', hint: 'Alt+T', action: () => { openTab('/dashboard'); } },
    { label: 'Command palette', icon: 'search', hint: 'Ctrl+K', action: openPalette },
    { label: 'Toggle sidebar', icon: 'sidebar', action: () => toggleSidebar() },
    { label: 'Full screen', icon: 'fullscreen', hint: 'Alt+Enter', action: toggleFullscreen },
]);

setExtraCommands(() => [
    { label: 'Toggle sidebar', icon: 'sidebar', group: 'View', run: () => toggleSidebar() },
    { label: 'Full screen', icon: 'fullscreen', group: 'View', hint: 'Alt+Enter', keywords: 'fullscreen maximize focus', run: toggleFullscreen },
    { label: 'Light theme', icon: 'appearance', group: 'View', keywords: 'theme mode', run: () => setThemeMode('light') },
    { label: 'Dark theme', icon: 'appearance', group: 'View', keywords: 'theme mode night', run: () => setThemeMode('dark') },
    { label: 'Follow the system theme', icon: 'appearance', group: 'View', keywords: 'theme mode auto', run: () => setThemeMode('system') },
    { label: 'New tab', icon: 'tab', group: 'View', hint: 'Alt+T', run: () => { openTab('/dashboard'); } },
    { label: 'View site', icon: 'external', group: 'Site', run: () => { window.open(boot.site.url + '/', '_blank', 'noopener'); } },
    { label: 'Log out', icon: 'logout', group: 'Account', run: () => { void logout(); } },
]);

/* Keyboard shortcut: "g" then a letter jumps between sections. */
let gPressed = 0;
document.addEventListener('keydown', (e) => {
    if (target(e).closest('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'g') { gPressed = Date.now(); return; }
    if (Date.now() - gPressed < 800) {
        const map: Record<string, string> = { o: '', p: 'posts', a: 'pages', m: 'media', s: 'settings', u: 'subscribers' };
        if (e.key in map) navigate('/dashboard' + (map[e.key] ? '/' + map[e.key] : ''));
        gPressed = 0;
    }
});

layout();

export { toast, confirmDialog, api };
