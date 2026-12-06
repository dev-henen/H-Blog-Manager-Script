/* Penrook dashboard: layout, client-side router and section loader. */
import { boot, can, esc, toast, api, confirmDialog, $, target } from './ui.js';
import type { Cleanup, RenderView } from './ui.js';

const ICONS: Record<string, string> = {
    home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    posts: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    pages: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    media: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 8"/>',
    subscribers: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
    appearance: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.8.7-1.4 1.5-1.4H16a5 5 0 0 0 5-5c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    account: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
};
export const icon = (name: string, size = 18): string =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

interface Section { path: string; label: string; icon: string; module: string; ability: string; hidden?: boolean }

/** Sections: path prefix, label, icon, module, required ability. */
const SECTIONS: Section[] = [
    { path: '', label: 'Overview', icon: 'home', module: 'overview', ability: 'access_dashboard' },
    { path: 'posts', label: boot.site_type?.labels?.posts || 'Posts', icon: 'posts', module: 'posts', ability: 'publish_posts' },
    { path: 'pages', label: 'Pages', icon: 'pages', module: 'pages', ability: 'manage_pages' },
    { path: 'media', label: 'Media', icon: 'media', module: 'media', ability: 'upload_media' },
    { path: 'subscribers', label: 'Subscribers', icon: 'subscribers', module: 'subscribers', ability: 'manage_subscribers' },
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
    const section = SECTIONS.find((s) => s.path === (parts[0] || '')) || SECTIONS[0];

    document.querySelectorAll<HTMLAnchorElement>('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.section === section.path));
    $(document, '#sidebar').classList.remove('open');
    document.querySelector('.user-menu')?.removeAttribute('open');

    if (typeof current.cleanup === 'function') current.cleanup();
    current = { cleanup: null };
    const view = $(document, '#view');
    view.innerHTML = '<div class="loading">Loading…</div>';
    setHeader(section.label);

    if (!can(section.ability)) {
        view.innerHTML = '<div class="empty">You do not have access to this section.</div>';
        return;
    }
    try {
        const mod: { render: RenderView } = await import(`./views/${section.module}.js?v=${boot.version}`);
        const cleanup = await mod.render(view, { params: parts.slice(1), query: new URLSearchParams(location.search) });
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
