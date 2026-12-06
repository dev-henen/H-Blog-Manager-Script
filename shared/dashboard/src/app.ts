/* Penrook dashboard: layout, client-side router and section loader. */
import { boot, can, esc, toast, api, confirmDialog, $, target, skeleton } from './ui.js';
import type { Cleanup, RenderView } from './ui.js';
import { icon } from './icons.js';

// The icon set lives in icons.ts; re-exported here for views that import it from app.js.
export { icon };

interface Section { path: string; label: string; icon: string; module: string; ability: string; hidden?: boolean }

/** Sections: path prefix, label, icon, module, required ability. */
const SECTIONS: Section[] = [
    { path: '', label: 'Overview', icon: 'home', module: 'overview', ability: 'access_dashboard' },
    // Posts belong to the Blog feature.
    ...((boot.features || []).some((f) => f.id === 'blog') ? [{ path: 'posts', label: 'Posts', icon: 'posts', module: 'posts', ability: 'publish_posts' }] : []),
    { path: 'pages', label: 'Pages', icon: 'pages', module: 'pages', ability: 'manage_pages' },
    // One section per enabled feature (Downloads, Video…): views/items.ts.
    ...(boot.features || []).filter((f) => f.kind !== 'posts').map((f) => ({ path: `f/${f.id}`, label: f.name, icon: f.icon, module: 'items', ability: 'edit_feature_items' })),
    { path: 'media', label: 'Media', icon: 'media', module: 'media', ability: 'upload_media' },
    { path: 'subscribers', label: 'Subscribers', icon: 'subscribers', module: 'subscribers', ability: 'manage_subscribers' },
    { path: 'features', label: 'Features', icon: 'layers', module: 'features', ability: 'manage_features' },
    { path: 'appearance', label: 'Appearance', icon: 'appearance', module: 'appearance', ability: 'manage_themes' },
    { path: 'users', label: 'Users', icon: 'users', module: 'users', ability: 'manage_users' },
    { path: 'settings', label: 'Settings', icon: 'settings', module: 'settings', ability: 'manage_settings' },
    { path: 'system', label: 'System', icon: 'system', module: 'system', ability: 'use_tools' },
    { path: 'account', label: 'My account', icon: 'account', module: 'account', ability: 'access_dashboard', hidden: true },
];

/** Returns false to block leaving; `silent` is true for beforeunload (no confirm() allowed). */
type LeaveGuard = (silent?: boolean) => boolean;

const app = $(document, '#app');
let current: { cleanup: Cleanup | null } = { cleanup: null };
let leaveGuard: LeaveGuard | null = null;

/** Views can block navigation (e.g. unsaved editor changes). */
export function setLeaveGuard(fn: LeaveGuard | null): void { leaveGuard = fn; }

function layout() {
    const u = boot.user;
    const initials = (u.name || u.email).split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
    app.innerHTML = `
        <aside class="sidebar" id="sidebar">
            <a class="logo" href="/dashboard" data-nav>
                <img src="/images/brand/penrook-mark.svg" alt="" width="30" height="30">
                <span>${esc(boot.site.name)}</span>
            </a>
            <nav class="nav" aria-label="Dashboard">
                ${SECTIONS.filter((s) => !s.hidden && can(s.ability)).map((s) => `
                    <a href="/dashboard${s.path ? '/' + s.path : ''}" data-nav data-section="${s.path}">${icon(s.icon)}<span>${esc(s.label)}</span>
                    ${s.path === 'system' && boot.update_available ? '<span class="dot" title="Update available"></span>' : ''}</a>`).join('')}
            </nav>
            <div class="sidebar-foot">
                <a href="${esc(boot.site.url)}/" target="_blank" rel="noopener">${icon('external')}<span>View site</span></a>
                <span class="version">Penrook ${esc(boot.version)}</span>
            </div>
        </aside>
        <div class="main">
            <header class="topbar">
                <button class="icon-btn menu-btn" id="menu-btn" aria-label="Menu">${icon('menu', 20)}</button>
                <div class="topbar-title" id="page-title"></div>
                <div class="topbar-actions" id="page-actions"></div>
                <details class="user-menu">
                    <summary aria-label="Account menu"><span class="avatar">${esc(initials)}</span></summary>
                    <div class="menu">
                        <div class="menu-head"><strong>${esc(u.name)}</strong><small>${esc(u.email)} · ${esc(u.role)}</small></div>
                        <div class="theme-switch" role="group" aria-label="Appearance">
                            ${(['light', 'dark', 'system'] as const).map((m) => `<button type="button" data-theme-mode="${m}" class="${themeMode() === m ? 'on' : ''}">${m === 'system' ? 'System' : m === 'light' ? 'Light' : 'Dark'}</button>`).join('')}
                        </div>
                        <a href="/dashboard/account" data-nav>${icon('account')} My account</a>
                        <button type="button" id="logout">${icon('logout')} Log out</button>
                    </div>
                </details>
            </header>
            <main class="content" id="view" tabindex="-1"></main>
        </div>`;
    app.removeAttribute('aria-busy');

    $(document, '#menu-btn').addEventListener('click', () => $(document, '#sidebar').classList.toggle('open'));
    $(document, '#logout').addEventListener('click', logout);
    $(document, '.theme-switch').addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-theme-mode]');
        if (!b) return;
        setThemeMode(b.dataset.themeMode as ThemeMode);
        document.querySelectorAll<HTMLElement>('[data-theme-mode]').forEach((x) => x.classList.toggle('on', x === b));
    });
}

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
}

async function logout() {
    const form = document.createElement('form');
    form.method = 'post';
    form.action = '/logout';
    form.innerHTML = `<input type="hidden" name="_token" value="${esc($<HTMLMetaElement>(document, 'meta[name="csrf-token"]').content)}">`;
    document.body.appendChild(form);
    form.submit();
}

/** Set the title and the action buttons in the top bar. */
export function setHeader(title: string, actionsHtml = ''): void {
    $(document, '#page-title').textContent = title;
    document.title = `${title} · ${boot.site.name}`;
    $(document, '#page-actions').innerHTML = actionsHtml;
}

export function navigate(url: string, { replace = false } = {}): void {
    if (leaveGuard && !leaveGuard()) return;
    leaveGuard = null;
    history[replace ? 'replaceState' : 'pushState']({}, '', url);
    route();
}

async function route() {
    const path = location.pathname.replace(/^\/dashboard\/?/, '').replace(/\/$/, '');
    const parts = path === '' ? [] : path.split('/');
    // Feature sections have two-part paths (f/<id>).
    const section = SECTIONS.find((s) => s.path === parts.slice(0, 2).join('/') && s.path.includes('/'))
        || SECTIONS.find((s) => s.path === (parts[0] || '')) || SECTIONS[0];
    const depth = section.path === '' ? 0 : section.path.split('/').length;

    document.querySelectorAll<HTMLAnchorElement>('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.section === section.path));
    $(document, '#sidebar').classList.remove('open');
    document.querySelector('.user-menu')?.removeAttribute('open');

    if (typeof current.cleanup === 'function') current.cleanup();
    current = { cleanup: null };
    const view = $(document, '#view');
    view.innerHTML = skeleton('page');
    setHeader(section.label);

    if (!can(section.ability)) {
        view.innerHTML = '<div class="empty">You do not have access to this section.</div>';
        return;
    }
    try {
        const mod: { render: RenderView } = await import(`./views/${section.module}.js?v=${boot.version}`);
        const cleanup = await mod.render(view, { params: parts.slice(Math.max(depth, 1)), query: new URLSearchParams(location.search), section: section.path });
        current.cleanup = cleanup || null;
        view.focus({ preventScroll: true });
    } catch (err) {
        console.error(err);
        view.innerHTML = `<div class="empty error">Could not load this section: ${esc(err instanceof Error ? err.message : err)}</div>`;
    }
}

/* Intercept in-app links. */
document.addEventListener('click', (e) => {
    const a = target(e).closest<HTMLAnchorElement>('a[data-nav], a[href^="/dashboard"]');
    if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const href = a.getAttribute('href') || '';
    if (!href.startsWith('/dashboard') || href.startsWith('/dashboard/api') || href.startsWith('/dashboard/assets')) return;
    e.preventDefault();
    navigate(href);
});
window.addEventListener('popstate', () => {
    if (leaveGuard && !leaveGuard()) { history.forward(); return; }
    route();
});
window.addEventListener('beforeunload', (e) => {
    if (leaveGuard && !leaveGuard(true)) { e.preventDefault(); e.returnValue = ''; }
});

/* Keyboard shortcut: "g" then a letter jumps between sections. */
let gPressed = 0;
document.addEventListener('keydown', (e) => {
    if (target(e).closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'g') { gPressed = Date.now(); return; }
    if (Date.now() - gPressed < 800) {
        const map: Record<string, string> = { o: '', p: 'posts', a: 'pages', m: 'media', s: 'settings', u: 'subscribers' };
        if (e.key in map) navigate('/dashboard' + (map[e.key] ? '/' + map[e.key] : ''));
        gPressed = 0;
    }
});

layout();
route();

export { toast, confirmDialog, api };
