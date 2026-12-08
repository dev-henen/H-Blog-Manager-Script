/*
 * Penrook dashboard workspace: views run in hosts, like documents in a desktop app.
 *
 *   tabs      several views open at once (drag to reorder, middle/Ctrl+click opens a link in a new tab)
 *   drawer    a resizable side panel on the right for editing and quick actions
 *   windows   floating views: drag by the title, resize from any edge, minimise to the window bar, maximise
 *
 * A host keeps its view alive while hidden, so unsaved work survives switching tabs, and a view can
 * move between tab, drawer and window without reloading. Open tabs and windows are remembered in
 * this browser. The address bar follows the active tab.
 */
import { boot, can, esc, $, skeleton, copyText, target, leave } from './ui.js';
import type { Cleanup, RenderView, LeaveGuard, ViewHost } from './ui.js';
import { icon } from './icons.js';
import { splitter } from './resize.js';
import { setGlobalMenu, showMenu, closeMenu } from './contextmenu.js';
import type { MenuItem } from './contextmenu.js';

export interface Section { path: string; label: string; icon: string; module: string; ability: string; hidden?: boolean }

/** Sections: path prefix, label, icon, view module, required ability. */
export const SECTIONS: Section[] = [
    { path: '', label: 'Overview', icon: 'home', module: 'overview', ability: 'access_dashboard' },
    // Posts belong to the Blog feature.
    ...((boot.features || []).some((f) => f.id === 'blog') ? [{ path: 'posts', label: 'Writing', icon: 'posts', module: 'posts', ability: 'publish_posts' }] : []),
    { path: 'pages', label: 'Pages', icon: 'pages', module: 'pages', ability: 'manage_pages' },
    { path: 'design', label: 'Design', icon: 'design', module: 'design', ability: 'manage_pages' },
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

/** A dashboard page URL (not the API or static files)? */
export function isDashboardUrl(href: string | null | undefined): boolean {
    if (!href) return false;
    let u: URL;
    try { u = new URL(href, location.origin); } catch { return false; }
    if (u.origin !== location.origin) return false;
    return /^\/dashboard(\/|$)/.test(u.pathname) && !/^\/dashboard\/(api|assets)(\/|$)/.test(u.pathname);
}

/** "/dashboard/posts?x=1" for any form of a dashboard URL. */
export function normalize(url: string): string {
    const u = new URL(url, location.origin);
    const path = u.pathname.replace(/\/+$/, '') || '/dashboard';
    return path + u.search;
}

export function sectionFor(url: string): { section: Section; parts: string[]; depth: number; query: URLSearchParams } {
    const u = new URL(url, location.origin);
    const path = u.pathname.replace(/^\/dashboard\/?/, '').replace(/\/$/, '');
    const parts = path === '' ? [] : path.split('/');
    // Feature sections have two-part paths (f/<id>).
    const section = SECTIONS.find((s) => s.path.includes('/') && s.path === parts.slice(0, 2).join('/'))
        || SECTIONS.find((s) => s.path === (parts[0] || '')) || SECTIONS[0];
    const depth = section.path === '' ? 0 : section.path.split('/').length;
    return { section, parts, depth, query: u.searchParams };
}

/* ======================================================================== */
/* Hosts                                                                    */
/* ======================================================================== */

const hosts = new WeakMap<Element, Host>();
/** The host (tab, drawer or window) an element belongs to. */
export function hostFor(el: Element | null): Host | null {
    const h = el?.closest('.host');
    return h ? hosts.get(h) ?? null : null;
}

export class Host {
    kind: 'tab' | 'drawer' | 'window';
    readonly el: HTMLElement;
    readonly head: HTMLElement;
    readonly tools: HTMLElement;
    readonly body: HTMLElement;
    private readonly titleEl: HTMLElement;
    private readonly actionsEl: HTMLElement;
    url: string;
    title = '';
    loaded = false;
    private cleanup: Cleanup | null = null;
    private guard: LeaveGuard | null = null;
    private seq = 0;
    /** Set by the container (tab strip, drawer, window). */
    onChange: () => void = () => {};
    onNavigated: (url: string, replace: boolean) => void = () => {};
    closer: () => boolean = () => false;

    constructor(kind: Host['kind'], url: string) {
        this.kind = kind;
        this.url = normalize(url);
        this.el = document.createElement('section');
        this.el.className = 'host';
        this.el.innerHTML = '<header class="host-head"><div class="host-title"></div><div class="host-actions"></div><div class="host-tools"></div></header>'
            + '<div class="host-body" tabindex="-1"></div>';
        this.head = $(this.el, '.host-head');
        this.titleEl = $(this.el, '.host-title');
        this.actionsEl = $(this.el, '.host-actions');
        this.tools = $(this.el, '.host-tools');
        this.body = $(this.el, '.host-body');
        this.title = sectionFor(this.url).section.label;
        this.titleEl.textContent = this.title;
        hosts.set(this.el, this);
    }

    get section(): Section { return sectionFor(this.url).section; }

    setHeader(title: string, actionsHtml = ''): void {
        this.title = title;
        this.titleEl.textContent = title;
        this.actionsEl.innerHTML = actionsHtml;
        this.onChange();
    }

    canLeave(silent = false): boolean { return !this.guard || this.guard(silent); }

    /** Render `url` here (no leave check: callers do that). */
    async load(url: string = this.url): Promise<void> {
        const seq = ++this.seq;
        this.url = normalize(url);
        this.loaded = true;
        if (this.cleanup) { try { this.cleanup(); } catch (err) { console.error(err); } }
        this.cleanup = null;
        this.guard = null;
        const { section, parts, depth, query } = sectionFor(this.url);
        this.setHeader(section.label);
        this.body.innerHTML = skeleton('page');
        this.body.scrollTop = 0;
        if (!can(section.ability)) {
            this.body.innerHTML = '<div class="empty">You do not have access to this section.</div>';
            return;
        }
        // The view talks to this proxy, which ignores it once something else is shown here.
        const live = (): boolean => seq === this.seq;
        const self = this;
        const proxy: ViewHost = {
            get kind() { return self.kind; },
            get url() { return self.url; },
            get actions() { return self.actionsEl; },
            setHeader: (t, a) => { if (live()) self.setHeader(t, a); },
            navigate: (u, o) => { if (live()) self.navigate(u, o); },
            setLeaveGuard: (fn) => { if (live()) self.guard = fn; },
            replaceUrl: (u) => { if (live()) { self.url = normalize(u); self.onNavigated(self.url, true); } },
            done: (fallback) => { if (live()) self.done(fallback); },
        };
        try {
            const mod: { render: RenderView } = await import(`./views/${section.module}.js`);
            if (!live()) return;
            const cleanup = await mod.render(this.body, { params: parts.slice(Math.max(depth, 1)), query, section: section.path, host: proxy });
            if (!live()) { cleanup?.(); return; }
            this.cleanup = cleanup || null;
        } catch (err) {
            console.error(err);
            if (live()) this.body.innerHTML = `<div class="empty error">Could not load this section: ${esc(err instanceof Error ? err.message : err)}</div>`;
        }
    }

    /** Show another URL here, after asking when there are unsaved changes. */
    navigate(url: string, { replace = false }: { replace?: boolean } = {}): boolean {
        if (!this.canLeave()) return false;
        this.guard = null;
        void this.load(url);
        this.onNavigated(this.url, replace);
        return true;
    }

    reload(): void { this.navigate(this.url, { replace: true }); }

    done(fallback: string): void {
        this.guard = null;
        if (this.kind === 'tab') this.navigate(fallback);
        else this.closer();
    }

    destroy(): void {
        this.seq++;
        if (this.cleanup) { try { this.cleanup(); } catch (err) { console.error(err); } }
        this.cleanup = null;
        this.el.remove();
    }

    focus(): void { this.body.focus({ preventScroll: true }); }
}

/* ======================================================================== */
/* Layout elements (created by app.ts)                                      */
/* ======================================================================== */

let strip: HTMLElement;
let panels: HTMLElement;
let drawerEl: HTMLElement;
let layer: HTMLElement;
let winbar: HTMLElement;

/* ======================================================================== */
/* Tabs                                                                     */
/* ======================================================================== */

interface Tab { host: Host; el: HTMLElement }
const tabs: Tab[] = [];
let active: Tab | null = null;
const MAX_TABS = 20;

export function activeHost(): Host | null { return active?.host ?? null; }

function drawTab(t: Tab): void {
    const s = t.host.section;
    t.el.innerHTML = `<span class="tab-icon">${icon(s.icon, 15)}</span><span class="tab-title">${esc(t.host.title || s.label)}</span>`
        + `<button type="button" class="tab-close" aria-label="Close tab" title="Close">${icon('close', 13)}</button>`;
    t.el.title = t.host.title || s.label;
    t.el.setAttribute('aria-selected', String(t === active));
    t.el.classList.toggle('active', t === active);
}

function adoptAsTab(host: Host, index?: number): Tab {
    host.kind = 'tab';
    host.tools.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'tab';
    el.setAttribute('role', 'tab');
    el.tabIndex = 0;
    el.draggable = true;
    const t: Tab = { host, el };
    host.onChange = () => { drawTab(t); if (t === active) { document.title = `${host.title} · ${boot.site.name}`; markNav(); } persist(); };
    host.onNavigated = (url, replace) => {
        drawTab(t);
        if (t === active) { setAddress(url, replace ? 'replace' : 'push'); markNav(); }
        persist();
    };
    host.closer = () => closeTab(t);
    host.el.hidden = true;
    panels.appendChild(host.el);
    const at = index === undefined ? tabs.length : Math.max(0, Math.min(index, tabs.length));
    tabs.splice(at, 0, t);
    strip.insertBefore(el, tabs[at + 1]?.el ?? null);
    drawTab(t);
    while (tabs.length > MAX_TABS) {
        const old = tabs.find((x) => x !== active && x !== t && x.host.canLeave(true));
        if (!old) break;
        removeTab(old);
    }
    return t;
}

export function openTab(url: string, { activate: show = true, index }: { activate?: boolean; index?: number } = {}): Host {
    const host = new Host('tab', url);
    const t = adoptAsTab(host, index ?? (active ? tabs.indexOf(active) + 1 : undefined));
    if (show) activateTab(t, 'push'); else persist();
    return host;
}

function setAddress(url: string, how: 'push' | 'replace' | 'none'): void {
    if (how === 'none' || normalize(location.pathname + location.search) === url) return;
    history[how === 'push' ? 'pushState' : 'replaceState']({}, '', url);
}

function activateTab(t: Tab, how: 'push' | 'replace' | 'none' = 'replace'): void {
    if (active && active !== t) active.host.el.hidden = true;
    active = t;
    tabs.forEach(drawTab);
    t.host.el.hidden = false;
    if (!t.host.loaded) void t.host.load();
    setAddress(t.host.url, how);
    document.title = `${t.host.title} · ${boot.site.name}`;
    t.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    markNav();
    persist();
}

function removeTab(t: Tab): void {
    const i = tabs.indexOf(t);
    tabs.splice(i, 1);
    leave(t.el, () => t.el.remove());
    t.host.destroy();
}

export function closeTab(t: Tab): boolean {
    if (!t.host.canLeave()) return false;
    const i = tabs.indexOf(t);
    removeTab(t);
    if (active === t) {
        active = null;
        if (tabs.length) activateTab(tabs[Math.min(i, tabs.length - 1)]);
        else openTab('/dashboard');
    }
    persist();
    return true;
}

/** Take a host out of its tab without destroying it (to move it into a window or the drawer). */
function detachTab(t: Tab): Host {
    const i = tabs.indexOf(t);
    tabs.splice(i, 1);
    t.el.remove();
    if (active === t) {
        active = null;
        if (tabs.length) activateTab(tabs[Math.min(i, tabs.length - 1)]);
        else openTab('/dashboard');
    }
    t.host.el.hidden = false;
    return t.host;
}

/** Highlight the sidebar entry of the active tab's section. */
function markNav(): void {
    const path = active?.host.section.path ?? '';
    document.querySelectorAll<HTMLAnchorElement>('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.section === path));
}

/* ======================================================================== */
/* Drawer                                                                   */
/* ======================================================================== */

let drawerHost: Host | null = null;

function drawerTools(): string {
    return `<button type="button" class="icon-btn" data-drawer="tab" title="Open as tab" aria-label="Open as tab">${icon('tab', 16)}</button>`
        + `<button type="button" class="icon-btn" data-drawer="window" title="Open in window" aria-label="Open in window">${icon('window', 16)}</button>`
        + `<button type="button" class="icon-btn" data-drawer="close" title="Close (Esc)" aria-label="Close panel">${icon('close', 16)}</button>`;
}

function adoptAsDrawer(host: Host): void {
    if (drawerHost && drawerHost !== host) { drawerHost.destroy(); }
    drawerHost = host;
    host.kind = 'drawer';
    host.tools.innerHTML = drawerTools();
    host.onChange = () => {};
    host.onNavigated = () => persist();
    host.closer = () => closeDrawer();
    host.el.hidden = false;
    drawerEl.classList.remove('leaving');
    // A host still sliding out (closed a moment ago) steps aside at once; leave() destroys it.
    drawerEl.querySelectorAll<HTMLElement>(':scope > .host').forEach((h) => { if (h !== host.el) h.hidden = true; });
    drawerEl.appendChild(host.el);
    drawerEl.hidden = false;
    document.documentElement.classList.add('has-drawer');
}

/** Open a URL in the side drawer (replacing what it shows, after asking about unsaved changes). */
export function openDrawer(url: string): Host | null {
    if (drawerHost) {
        if (drawerHost.url !== normalize(url) && !drawerHost.navigate(url)) return null;
        drawerEl.hidden = false;
        document.documentElement.classList.add('has-drawer');
        drawerHost.focus();
        return drawerHost;
    }
    const host = new Host('drawer', url);
    adoptAsDrawer(host);
    void host.load().then(() => host.focus());
    persist();
    return host;
}

export function closeDrawer(): boolean {
    if (!drawerHost) return true;
    if (!drawerHost.canLeave()) return false;
    const host = drawerHost;
    drawerHost = null;
    // Slide out with its content, then clear it (unless something opened in the drawer meanwhile).
    leave(drawerEl, () => { host.destroy(); if (!drawerHost) drawerEl.hidden = true; });
    document.documentElement.classList.remove('has-drawer');
    active?.host.focus();
    persist();
    return true;
}

function releaseDrawer(): Host | null {
    const host = drawerHost;
    if (!host) return null;
    drawerHost = null;
    drawerEl.hidden = true;
    document.documentElement.classList.remove('has-drawer');
    return host;
}

/* ======================================================================== */
/* Windows                                                                  */
/* ======================================================================== */

interface Win { host: Host; el: HTMLElement; chip: HTMLElement; x: number; y: number; w: number; h: number; min: boolean; max: boolean }
const wins: Win[] = [];
let zTop = 10;

function winTools(w: Win): string {
    return `<button type="button" class="icon-btn" data-win="min" title="Minimise" aria-label="Minimise">${icon('minimize', 16)}</button>`
        + `<button type="button" class="icon-btn" data-win="max" title="${w.max ? 'Restore' : 'Maximise'}" aria-label="${w.max ? 'Restore' : 'Maximise'}">${icon(w.max ? 'restore' : 'maximize', 15)}</button>`
        + `<button type="button" class="icon-btn" data-win="tab" title="Open as tab" aria-label="Open as tab">${icon('tab', 16)}</button>`
        + `<button type="button" class="icon-btn" data-win="close" title="Close" aria-label="Close window">${icon('close', 16)}</button>`;
}

const winAnim = new WeakMap<HTMLElement, number>();

/** Where the window's chip is, relative to the window: the minimise and restore animations move between the two. */
function aimAtChip(w: Win): void {
    const from = w.el.getBoundingClientRect();
    const to = w.chip.getBoundingClientRect();
    if (!from.width || !to.width) return;
    const s = w.el.style;
    s.setProperty('--chip-x', `${to.left + to.width / 2 - (from.left + from.width / 2)}px`);
    s.setProperty('--chip-y', `${to.top + to.height / 2 - (from.top + from.height / 2)}px`);
    s.setProperty('--chip-sx', String(Math.max(0.05, to.width / from.width)));
    s.setProperty('--chip-sy', String(Math.max(0.03, to.height / from.height)));
}

function place(w: Win): void {
    const r = layer.getBoundingClientRect();
    w.w = Math.max(320, Math.min(w.w, r.width));
    w.h = Math.max(220, Math.min(w.h, r.height));
    w.x = Math.max(0, Math.min(w.x, r.width - 120));
    w.y = Math.max(0, Math.min(w.y, r.height - 40));
    Object.assign(w.el.style, { left: w.x + 'px', top: w.y + 'px', width: w.w + 'px', height: w.h + 'px' });
    // Maximise and restore glide (the transition class is on only for the change, not while dragging).
    if (w.el.classList.contains('max') !== w.max && !w.el.hidden) {
        w.el.classList.add('win-anim');
        clearTimeout(winAnim.get(w.el));
        winAnim.set(w.el, window.setTimeout(() => w.el.classList.remove('win-anim'), 340));
    }
    w.el.classList.toggle('max', w.max);
    // Minimising shrinks the window into its chip in the window bar; restoring grows it back out of the chip.
    if (w.min) {
        if (!w.el.hidden && !w.el.classList.contains('minimizing')) {
            aimAtChip(w);
            leave(w.el, () => { if (w.min) w.el.hidden = true; }, 'minimizing');
        }
    } else {
        const wasHidden = w.el.hidden;
        w.el.classList.remove('minimizing');
        w.el.hidden = false;
        if (wasHidden && w.el.isConnected) {
            aimAtChip(w);
            w.el.classList.add('restoring');
            const settle = (): void => { if (w.el.classList.contains('restoring')) w.el.classList.replace('restoring', 'settled'); };
            w.el.addEventListener('animationend', settle, { once: true });
            setTimeout(settle, 400);
        }
    }
    w.host.tools.innerHTML = winTools(w);
    drawWinbar();
}

function raise(w: Win): void {
    w.el.style.zIndex = String(++zTop);
    wins.forEach((x) => x.el.classList.toggle('focused', x === w));
}

function drawWinbar(): void {
    winbar.hidden = wins.length === 0;
    wins.forEach((w) => {
        w.chip.innerHTML = `${icon(w.host.section.icon, 14)}<span>${esc(w.host.title)}</span>`;
        w.chip.classList.toggle('min', w.min);
        w.chip.title = w.min ? 'Restore window' : 'Minimise window';
    });
}

function adoptAsWindow(host: Host, geom?: Partial<Win>): Win {
    host.kind = 'window';
    const el = document.createElement('div');
    el.className = 'win';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', host.title);
    const r = layer.getBoundingClientRect();
    const n = wins.length;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'win-chip';
    const w: Win = {
        host, el, chip,
        x: geom?.x ?? 40 + (n % 6) * 28, y: geom?.y ?? 24 + (n % 6) * 28,
        w: geom?.w ?? Math.min(860, r.width - 80), h: geom?.h ?? Math.min(600, r.height - 48),
        min: geom?.min ?? false, max: geom?.max ?? false,
    };
    el.appendChild(host.el);
    el.insertAdjacentHTML('beforeend', ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => `<div class="rz rz-${d}" data-rz="${d}"></div>`).join(''));
    host.el.hidden = false;
    el.hidden = w.min; // a window restored minimised appears without the minimise animation
    layer.appendChild(el);
    winbar.appendChild(chip);
    wins.push(w);
    host.onChange = () => { el.setAttribute('aria-label', host.title); drawWinbar(); persist(); };
    host.onNavigated = () => { drawWinbar(); persist(); };
    host.closer = () => closeWindow(w);

    // Move by the title bar; double-click toggles maximise.
    host.head.addEventListener('pointerdown', (e) => {
        if (host.kind !== 'window' || e.button !== 0 || w.max) return;
        if ((e.target as Element).closest('button, a, input, select, textarea, label, .host-actions')) return;
        e.preventDefault();
        const sx = e.clientX - w.x, sy = e.clientY - w.y;
        host.head.setPointerCapture(e.pointerId);
        document.documentElement.classList.add('moving');
        const move = (ev: PointerEvent): void => { w.x = ev.clientX - sx; w.y = ev.clientY - sy; place(w); };
        const up = (): void => {
            host.head.removeEventListener('pointermove', move); host.head.removeEventListener('pointerup', up);
            document.documentElement.classList.remove('moving'); persist();
        };
        host.head.addEventListener('pointermove', move);
        host.head.addEventListener('pointerup', up);
    });
    host.head.addEventListener('dblclick', (e) => {
        if (host.kind !== 'window' || (e.target as Element).closest('button, a, input, select, .host-actions')) return;
        w.max = !w.max; place(w); persist();
    });
    // Resize from edges and corners.
    el.addEventListener('pointerdown', (e) => {
        raise(w);
        const d = (e.target as HTMLElement).dataset?.rz;
        if (!d || w.max) return;
        e.preventDefault();
        const start = { x: e.clientX, y: e.clientY, l: w.x, t: w.y, w: w.w, h: w.h };
        const handle = e.target as HTMLElement;
        handle.setPointerCapture(e.pointerId);
        document.documentElement.classList.add('resizing');
        const move = (ev: PointerEvent): void => {
            const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
            if (d.includes('e')) w.w = start.w + dx;
            if (d.includes('s')) w.h = start.h + dy;
            if (d.includes('w')) { w.w = Math.max(320, start.w - dx); w.x = start.l + (start.w - w.w); }
            if (d.includes('n')) { w.h = Math.max(220, start.h - dy); w.y = start.t + (start.h - w.h); }
            place(w);
        };
        const up = (): void => {
            handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up);
            document.documentElement.classList.remove('resizing'); persist();
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
    });
    el.addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-win]');
        if (!b || !el.contains(b) || b.closest('.host') !== host.el) return;
        const a = b.dataset.win;
        if (a === 'min') minimize(w, true);
        else if (a === 'max') { w.max = !w.max; place(w); persist(); }
        else if (a === 'tab') windowToTab(w);
        else if (a === 'close') closeWindow(w);
    });
    chip.addEventListener('click', () => {
        if (w.min) { minimize(w, false); raise(w); }
        else if (w.el.classList.contains('focused')) minimize(w, true);
        else raise(w);
    });
    chip.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        showMenu(e.clientX, e.clientY, windowMenu(w));
    });
    place(w);
    raise(w);
    return w;
}

function minimize(w: Win, on: boolean): void {
    w.min = on;
    if (!on && !w.host.loaded) void w.host.load();
    place(w);
    persist();
}

/** Open a URL in a new floating window. */
export function openWindow(url: string, geom?: Partial<Win>): Host {
    if (window.matchMedia('(max-width: 640px)').matches) return openTab(url);
    const host = new Host('window', url);
    const w = adoptAsWindow(host, geom);
    if (!w.min) void host.load();
    persist();
    return host;
}

export function closeWindow(w: Win): boolean {
    if (!w.host.canLeave()) return false;
    wins.splice(wins.indexOf(w), 1);
    w.chip.remove();
    drawWinbar();
    persist();
    leave(w.el, () => { w.host.destroy(); w.el.remove(); });
    return true;
}

function releaseWindow(w: Win): Host {
    wins.splice(wins.indexOf(w), 1);
    w.el.remove();
    w.chip.remove();
    w.host.tools.innerHTML = '';
    drawWinbar();
    return w.host;
}

function windowToTab(w: Win): void {
    const host = releaseWindow(w);
    activateTab(adoptAsTab(host, active ? tabs.indexOf(active) + 1 : undefined), 'push');
    if (!host.loaded) void host.load();
}

function windowMenu(w: Win): MenuItem[] {
    return [
        { label: w.min ? 'Restore' : 'Minimise', icon: w.min ? 'restore' : 'minimize', action: () => { minimize(w, !w.min); if (!w.min) raise(w); } },
        { label: w.max ? 'Restore size' : 'Maximise', icon: w.max ? 'restore' : 'maximize', action: () => { w.max = !w.max; if (w.min) w.min = false; place(w); raise(w); persist(); } },
        { label: 'Open as tab', icon: 'tab', action: () => windowToTab(w) },
        { label: 'Reload', icon: 'refresh', action: () => w.host.reload() },
        'sep',
        { label: 'Close window', icon: 'close', action: () => { closeWindow(w); } },
    ];
}

/* ======================================================================== */
/* Moving views between containers                                          */
/* ======================================================================== */

export function tabToWindow(t: Tab, at?: { x: number; y: number }): void {
    const host = detachTab(t);
    const r = layer.getBoundingClientRect();
    adoptAsWindow(host, at ? { x: at.x - r.left - 120, y: at.y - r.top - 16 } : undefined);
    persist();
}

function drawerTo(kind: 'tab' | 'window'): void {
    const host = releaseDrawer();
    if (!host) return;
    if (kind === 'tab') activateTab(adoptAsTab(host, active ? tabs.indexOf(active) + 1 : undefined), 'push');
    else adoptAsWindow(host);
    persist();
}

/* ======================================================================== */
/* Opening URLs                                                             */
/* ======================================================================== */

export type OpenMode = 'here' | 'tab' | 'background' | 'drawer' | 'window';

/**
 * Open a dashboard URL. "here" navigates the host the click came from (or the active tab;
 * a sidebar link switches to a tab that already shows that page).
 */
export function openUrl(url: string, mode: OpenMode = 'here', from?: Element | null): void {
    closeMenu();
    const u = normalize(url);
    switch (mode) {
        case 'tab': openTab(u); return;
        case 'background': openTab(u, { activate: false }); return;
        case 'drawer': openDrawer(u); return;
        case 'window': openWindow(u); return;
    }
    const host = hostFor(from ?? null);
    if (host) { host.navigate(u); if (host.kind === 'tab') { const t = tabs.find((x) => x.host === host); if (t && t !== active) activateTab(t); } return; }
    const existing = tabs.find((t) => t.host.url === u);
    if (existing) { activateTab(existing, 'push'); return; }
    if (active) active.host.navigate(u);
    else openTab(u);
}

/** Show a URL in the active tab (what links and the command palette do by default). */
export function navigate(url: string): void { openUrl(url, 'here'); }

/* ======================================================================== */
/* Persistence                                                              */
/* ======================================================================== */

const KEY = 'penrook-workspace';
interface Saved {
    tabs: string[];
    active: number;
    windows: { url: string; x: number; y: number; w: number; h: number; min: boolean; max: boolean }[];
}
let persistTimer = 0;
let restoring = false;

function persist(): void {
    if (restoring) return;
    clearTimeout(persistTimer);
    persistTimer = window.setTimeout(() => {
        const saved: Saved = {
            tabs: tabs.map((t) => t.host.url),
            active: active ? tabs.indexOf(active) : 0,
            windows: wins.map((w) => ({ url: w.host.url, x: w.x, y: w.y, w: w.w, h: w.h, min: w.min, max: w.max })),
        };
        try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ }
    }, 150);
}

function readSaved(): Saved | null {
    try {
        const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null;
        if (!s || !Array.isArray(s.tabs)) return null;
        s.tabs = s.tabs.filter((u) => typeof u === 'string' && isDashboardUrl(u)).slice(0, MAX_TABS);
        s.windows = (Array.isArray(s.windows) ? s.windows : []).filter((w) => w && isDashboardUrl(w.url)).slice(0, 8);
        return s;
    } catch { return null; }
}

/* ======================================================================== */
/* General right-click items                                                */
/* ======================================================================== */

function tabOf(el: Element): Tab | undefined { return tabs.find((t) => t.el === el.closest('.tab')); }

function linkItems(a: HTMLAnchorElement): MenuItem[] {
    const href = a.getAttribute('href') || '';
    const abs = new URL(href, location.origin).href;
    if (!isDashboardUrl(href)) {
        return [
            { label: 'Open in a new browser tab', icon: 'external', action: () => { window.open(abs, '_blank', 'noopener'); } },
            { label: 'Copy link', icon: 'copy', action: () => copyText(abs) },
        ];
    }
    return [
        { label: 'Open', icon: 'arrow-right', action: () => openUrl(href, 'here', a) },
        { label: 'Open in new tab', icon: 'tab', hint: 'Ctrl+click', action: () => openUrl(href, 'tab') },
        { label: 'Open in side panel', icon: 'panel-right', action: () => openUrl(href, 'drawer') },
        { label: 'Open in window', icon: 'window', hint: 'Shift+click', action: () => openUrl(href, 'window') },
        'sep',
        { label: 'Copy link', icon: 'copy', action: () => copyText(abs) },
    ];
}

function tabItems(t: Tab): MenuItem[] {
    const i = tabs.indexOf(t);
    return [
        { label: 'Reload', icon: 'refresh', action: () => t.host.reload() },
        { label: 'Duplicate', icon: 'copy', action: () => { openTab(t.host.url, { index: i + 1 }); } },
        { label: 'Move to window', icon: 'window', action: () => tabToWindow(t) },
        { label: 'Open in side panel', icon: 'panel-right', action: () => openUrl(t.host.url, 'drawer') },
        'sep',
        { label: 'Close tab', icon: 'close', action: () => { closeTab(t); } },
        { label: 'Close other tabs', disabled: tabs.length < 2, action: () => { tabs.filter((x) => x !== t).forEach((x) => closeTab(x)); } },
        { label: 'Close tabs to the right', disabled: i === tabs.length - 1, action: () => { tabs.slice(i + 1).forEach((x) => closeTab(x)); } },
    ];
}

/** Items every menu can end with; app.ts adds the background ones (new post, sidebar…). */
let extraGeneral: (el: HTMLElement) => MenuItem[] = () => [];
export function setGeneralItems(fn: (el: HTMLElement) => MenuItem[]): void { extraGeneral = fn; }

setGlobalMenu((el, _e, hasSpecific) => {
    const items: MenuItem[] = [];
    const a = el.closest<HTMLAnchorElement>('a[href]');
    if (a && !hasSpecific) items.push(...linkItems(a));
    const tab = tabOf(el);
    if (tab) { items.push(...tabItems(tab)); return items; }
    const chipWin = wins.find((w) => w.chip.contains(el));
    if (chipWin) return windowMenu(chipWin);
    const host = hostFor(el);
    if (host) {
        if (items.length) items.push('sep');
        if (host.kind === 'window') {
            const w = wins.find((x) => x.host === host);
            if (w && el.closest('.host-head')) return [...items, ...windowMenu(w)];
            items.push({ label: 'Reload', icon: 'refresh', action: () => host.reload() });
        } else if (host.kind === 'drawer') {
            items.push(
                { label: 'Reload', icon: 'refresh', action: () => host.reload() },
                { label: 'Open as tab', icon: 'tab', action: () => drawerTo('tab') },
                { label: 'Open in window', icon: 'window', action: () => drawerTo('window') },
                { label: 'Close panel', icon: 'close', hint: 'Esc', action: () => { closeDrawer(); } },
            );
        } else {
            items.push({ label: 'Reload', icon: 'refresh', hint: 'Alt+R', action: () => host.reload() });
            const t = tabs.find((x) => x.host === host);
            if (t && !hasSpecific && !a) items.push({ label: 'Move to window', icon: 'window', action: () => tabToWindow(t) });
        }
    }
    if (!hasSpecific && !a) {
        const more = extraGeneral(el);
        if (more.length) { if (items.length) items.push('sep'); items.push(...more); }
    }
    return items;
});

/* ======================================================================== */
/* Start                                                                    */
/* ======================================================================== */

export interface WorkspaceElements { strip: HTMLElement; panels: HTMLElement; drawer: HTMLElement; layer: HTMLElement; winbar: HTMLElement; newTab: HTMLElement }

export function startWorkspace(els: WorkspaceElements): void {
    ({ strip, panels, drawer: drawerEl, layer, winbar } = els);

    // Drawer: resizable from its left edge.
    const handle = document.createElement('div');
    handle.className = 'drawer-handle';
    handle.setAttribute('aria-label', 'Resize side panel');
    drawerEl.prepend(handle);
    splitter(handle, {
        target: document.documentElement, cssVar: '--drawer', min: 340, initial: 640, key: 'penrook-drawer-width', invert: true,
        max: () => Math.max(360, window.innerWidth - 360),
    });
    drawerEl.addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-drawer]');
        if (!b || !drawerHost || b.closest('.host') !== drawerHost.el) return;
        if (b.dataset.drawer === 'close') closeDrawer();
        else drawerTo(b.dataset.drawer as 'tab' | 'window');
    });

    // Tab strip: activate, close (button or middle click), drag to reorder, drag out to a window.
    strip.addEventListener('click', (e) => {
        const t = tabOf(target(e));
        if (!t) return;
        if (target(e).closest('.tab-close')) { closeTab(t); return; }
        if (t !== active) activateTab(t, 'push');
    });
    strip.addEventListener('auxclick', (e) => { const t = tabOf(target(e)); if (t && e.button === 1) { e.preventDefault(); closeTab(t); } });
    strip.addEventListener('keydown', (e) => {
        const t = tabOf(target(e));
        if (!t) return;
        const i = tabs.indexOf(t);
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab(t, 'push'); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); tabs[(i + 1) % tabs.length].el.focus(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); tabs[(i - 1 + tabs.length) % tabs.length].el.focus(); }
        else if (e.key === 'Delete') { e.preventDefault(); closeTab(t); }
    });
    let dragging: Tab | null = null;
    strip.addEventListener('dragstart', (e) => {
        dragging = tabOf(target(e)) ?? null;
        if (dragging && e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', new URL(dragging.host.url, location.origin).href); }
        dragging?.el.classList.add('dragging');
    });
    strip.addEventListener('dragover', (e) => {
        if (!dragging) return;
        e.preventDefault();
        const over = tabOf(target(e));
        if (!over || over === dragging) return;
        const r = over.el.getBoundingClientRect();
        const after = e.clientX > r.left + r.width / 2;
        strip.insertBefore(dragging.el, after ? over.el.nextSibling : over.el);
        tabs.splice(tabs.indexOf(dragging), 1);
        tabs.splice(tabs.indexOf(over) + (after ? 1 : 0), 0, dragging);
    });
    strip.addEventListener('dragend', () => { dragging?.el.classList.remove('dragging'); dragging = null; persist(); });
    // Dropping a tab on the work area turns it into a window there.
    layer.parentElement?.addEventListener('dragover', (e) => { if (dragging) e.preventDefault(); });
    layer.parentElement?.addEventListener('drop', (e) => {
        if (!dragging || strip.contains(target(e))) return;
        e.preventDefault();
        const t = dragging;
        dragging = null;
        t.el.classList.remove('dragging');
        tabToWindow(t, { x: e.clientX, y: e.clientY });
    });
    els.newTab.addEventListener('click', () => openTab('/dashboard'));

    // Links anywhere: plain click opens "here", Ctrl/Cmd+click a background tab, Shift+click a window,
    // data-open="drawer|tab|window" picks the place.
    document.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button !== 0) return;
        const a = target(e).closest<HTMLAnchorElement>('a[href]');
        if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
        const href = a.getAttribute('href') || '';
        if (!isDashboardUrl(href)) return;
        e.preventDefault();
        const mode: OpenMode = e.ctrlKey || e.metaKey ? 'background' : e.shiftKey ? 'window' : ((a.dataset.open as OpenMode | undefined) || 'here');
        openUrl(href, mode, a);
    });
    document.addEventListener('auxclick', (e) => {
        if (e.button !== 1) return;
        const a = target(e).closest<HTMLAnchorElement>('a[href]');
        if (!a || !isDashboardUrl(a.getAttribute('href'))) return;
        e.preventDefault();
        openUrl(a.getAttribute('href') || '', 'background');
    });

    window.addEventListener('popstate', () => {
        const u = normalize(location.pathname + location.search);
        const existing = tabs.find((t) => t.host.url === u);
        if (existing) { if (existing !== active) activateTab(existing, 'none'); return; }
        if (!active) { openTab(u); return; }
        if (!active.host.canLeave()) { history.pushState({}, '', active.host.url); return; }
        void active.host.load(u);
        drawTab(active);
        markNav();
        persist();
    });
    window.addEventListener('beforeunload', (e) => {
        const all = [...tabs.map((t) => t.host), ...wins.map((w) => w.host), ...(drawerHost ? [drawerHost] : [])];
        if (all.some((h) => !h.canLeave(true))) { e.preventDefault(); e.returnValue = ''; }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && drawerHost && !e.defaultPrevented && !document.querySelector('dialog[open], .ctx-menu:not(.leaving), .editor.fullscreen')
            && !target(e).closest('textarea, select, [contenteditable]')) {
            closeDrawer();
            return;
        }
        if (!e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'r' || e.key === 'R') { e.preventDefault(); (hostFor(document.activeElement) ?? active?.host)?.reload(); }
        else if (e.key === 't' || e.key === 'T') { e.preventDefault(); openTab('/dashboard'); }
        else if (e.key === 'w' || e.key === 'W') { e.preventDefault(); if (active) closeTab(active); }
        else if (/^[1-9]$/.test(e.key)) { const t = tabs[Number(e.key) - 1]; if (t) { e.preventDefault(); activateTab(t, 'push'); } }
    });
    window.addEventListener('resize', () => wins.forEach(place));

    // Restore the last session's tabs and windows, then show the address bar's URL.
    restoring = true;
    const saved = readSaved();
    const here = normalize(location.pathname + location.search);
    if (saved) saved.tabs.forEach((u) => adoptAsTab(new Host('tab', u)));
    let first = here === '/dashboard' && saved && saved.tabs.length ? tabs[Math.min(Math.max(0, saved.active), tabs.length - 1)] : tabs.find((t) => t.host.url === here);
    if (!first) first = adoptAsTab(new Host('tab', here));
    saved?.windows.forEach((w) => {
        const host = new Host('window', w.url);
        adoptAsWindow(host, w);
        if (!w.min) void host.load();
    });
    restoring = false;
    activateTab(first, 'replace');
}

/** Every open host, for the command palette ("switch to…"). */
export function openHosts(): { host: Host; where: string; focus: () => void }[] {
    return [
        ...tabs.map((t) => ({ host: t.host, where: 'Tab', focus: () => activateTab(t, 'push') })),
        ...wins.map((w) => ({ host: w.host, where: 'Window', focus: () => { if (w.min) minimize(w, false); raise(w); } })),
        ...(drawerHost ? [{ host: drawerHost, where: 'Side panel', focus: () => drawerHost?.focus() }] : []),
    ];
}

export { closeMenu };
