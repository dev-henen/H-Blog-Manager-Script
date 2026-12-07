/*
 * Design: where pages, reusable sections and page layouts are designed.
 *
 *   /dashboard/design                      library (tabs: Pages, Sections, Layouts)
 *   /dashboard/design/page/new?from=…      new page (from a layout: preset:<id> or a saved layout's id)
 *   /dashboard/design/page/<id>            design a page
 *   /dashboard/design/section/new|<id>     a reusable section
 *   /dashboard/design/layout/new|<id>      a page layout
 */
import { api, esc, toast, showError, timeAgo, statusBadge, skeleton, target, on, modal, copyText } from '../ui.js';
import type { ViewContext, Cleanup, ViewHost } from '../ui.js';
import { icon } from '../icons.js';
import { contextMenu, showMenu } from '../contextmenu.js';
import type { MenuItem } from '../contextmenu.js';
import { openUrl } from '../workspace.js';
import type { Design } from '../design/render.js';
import { renderDesign } from '../design/render.js';
import { SECTIONS, LAYOUTS } from '../design/presets.js';
import { openDesigner, confirmDelete } from '../design/designer.js';
import type { DocKind } from '../design/designer.js';

interface LibItem { id: number; kind: 'section' | 'layout'; name: string; description: string; design: Design; updated_at: string }
interface PageRow { id: number; title: string; slug: string; status: string; designed: number | boolean; layout: string; updated_at: string }

export async function render(root: HTMLElement, { params, query, host }: ViewContext): Promise<Cleanup | void> {
    if (['page', 'section', 'layout'].includes(params[0]) && params[1]) {
        return openDesigner(root, host, params[0] as DocKind, params[1], query);
    }
    return library(root, host, query.get('tab') || 'pages');
}

/** A small live preview of a design. */
function thumb(design: Design, layout: 'theme' | 'canvas' = 'theme'): string {
    const doc = `<!doctype html><html><head><style>html,body{margin:0;overflow:hidden;background:#fff}body{font:16px/1.5 ui-sans-serif,system-ui,sans-serif;color:#111;width:1280px}</style></head><body>${renderDesign(design, { layout })}</body></html>`;
    return `<div class="dz-thumb"><iframe tabindex="-1" aria-hidden="true" loading="lazy" sandbox="" srcdoc="${esc(doc)}"></iframe></div>`;
}

async function library(root: HTMLElement, host: ViewHost, tab: string): Promise<Cleanup> {
    host.setHeader('Design', `<button type="button" class="btn" data-new-page>${icon('plus', 16)} New page</button>`);
    root.innerHTML = `
        <nav class="tabs" aria-label="Design">
            <a href="/dashboard/design?tab=pages" class="${tab === 'pages' ? 'on' : ''}" data-tab="pages">Pages</a>
            <a href="/dashboard/design?tab=sections" class="${tab === 'sections' ? 'on' : ''}" data-tab="sections">Sections</a>
            <a href="/dashboard/design?tab=layouts" class="${tab === 'layouts' ? 'on' : ''}" data-tab="layouts">Layouts</a>
        </nav>
        <p class="muted lead" data-intro></p>
        <div data-body>${skeleton('cards', 6)}</div>`;
    const body = root.querySelector('[data-body]') as HTMLElement;
    const intro = root.querySelector('[data-intro]') as HTMLElement;
    let pages: PageRow[] = [];
    let items: LibItem[] = [];

    async function load(): Promise<void> {
        try {
            if (tab === 'pages') {
                intro.textContent = 'Design what every page looks like. Pages made here can sit inside your theme or fill the whole window. Right-click a card for more.';
                pages = (await api<{ items: PageRow[] }>('/pages')).items;
                body.innerHTML = `<div class="dz-cards">${pages.map((p) => `
                    <article class="dz-card" data-page="${p.id}" tabindex="0">
                        <a href="/dashboard/design/page/${p.id}" data-open="tab" class="dz-card-link" aria-label="Design ${esc(p.title)}">
                            ${Number(p.designed) ? `<div class="dz-thumb"><iframe tabindex="-1" aria-hidden="true" loading="lazy" src="/preview/page/${p.id}"></iframe></div>` : `<div class="dz-thumb dz-thumb-text">${icon('pages', 28)}<span>Written page</span></div>`}
                        </a>
                        <div class="dz-card-body"><strong>${esc(p.title)}</strong>
                            <small class="muted">/p/${esc(p.slug)} · ${Number(p.designed) ? (p.layout === 'canvas' ? 'full canvas' : 'inside the theme') : 'not designed yet'} · ${esc(timeAgo(p.updated_at))}</small>
                            <span>${statusBadge(p.status).value}</span></div>
                        <button type="button" class="icon-btn dz-card-more" data-more title="More actions" aria-label="More actions">${icon('more', 16)}</button>
                    </article>`).join('')}</div>`;
            } else {
                const kind = tab === 'sections' ? 'section' : 'layout';
                intro.textContent = kind === 'section'
                    ? 'Sections are parts of a page you design once and drop into any page: a hero, a footer, a pricing table. Built-in ones get you started.'
                    : 'Layouts are whole pages to start new pages from. Built-in ones get you started; save your own from any design.';
                items = (await api<{ items: LibItem[] }>('/design/library', { query: { kind } })).items;
                const presets = kind === 'section' ? SECTIONS.map((s) => ({ id: s.id, name: s.name, description: s.description, design: { version: 1 as const, root: { id: 'root', type: 'frame' as const, style: {}, children: [s.build()] } }, layout: 'theme' as const }))
                    : LAYOUTS.map((l) => ({ id: l.id, name: l.name, description: l.description, design: l.build(), layout: l.layout }));
                body.innerHTML = `
                    <div class="panel-head"><h2 class="section-title">Yours</h2><a class="btn ghost small" href="/dashboard/design/${kind}/new" data-open="tab">${icon('plus', 15)} New ${kind}</a></div>
                    <div class="dz-cards">${items.map((it) => `
                        <article class="dz-card" data-item="${it.id}" tabindex="0">
                            <a href="/dashboard/design/${kind}/${it.id}" data-open="tab" class="dz-card-link" aria-label="Edit ${esc(it.name)}">${thumb(it.design, it.design.layout === 'canvas' ? 'canvas' : 'theme')}</a>
                            <div class="dz-card-body"><strong>${esc(it.name)}</strong><small class="muted">${esc(it.description || '')}${it.description ? ' · ' : ''}${esc(timeAgo(it.updated_at))}</small></div>
                            <button type="button" class="icon-btn dz-card-more" data-more title="More actions" aria-label="More actions">${icon('more', 16)}</button>
                        </article>`).join('') || `<p class="muted">None yet. ${kind === 'section' ? 'In the designer, select a frame and choose "Save as section", or start from a built-in one below.' : 'Start from a built-in layout below, or create a new one.'}</p>`}</div>
                    <h2 class="section-title">Built in</h2>
                    <div class="dz-cards">${presets.map((p) => `
                        <article class="dz-card" data-preset="${p.id}" tabindex="0">
                            <a href="/dashboard/design/${kind === 'section' ? 'section' : 'page'}/new?from=preset:${p.id}" data-open="tab" class="dz-card-link" aria-label="${kind === 'section' ? 'Customise' : 'New page from'} ${esc(p.name)}">${thumb(p.design, p.layout)}</a>
                            <div class="dz-card-body"><strong>${esc(p.name)}</strong><small class="muted">${esc(p.description)}</small></div>
                            <button type="button" class="icon-btn dz-card-more" data-more title="More actions" aria-label="More actions">${icon('more', 16)}</button>
                        </article>`).join('')}</div>`;
            }
            scaleThumbs(body);
        } catch (err) { showError(err); body.innerHTML = '<div class="empty">Could not load.</div>'; }
    }

    function menuFor(card: HTMLElement): MenuItem[] {
        if (card.dataset.page) {
            const p = pages.find((x) => String(x.id) === card.dataset.page);
            if (!p) return [];
            const url = `/dashboard/design/page/${p.id}`;
            const site = new URL(`/p/${p.slug}`, location.origin).href;
            return [
                { label: 'Design', icon: 'design', action: () => openUrl(url, 'tab') },
                { label: 'Design in window', icon: 'window', action: () => openUrl(url, 'window') },
                { label: 'Page settings', icon: 'settings', action: () => openUrl(`/dashboard/pages/${p.id}`, 'drawer') },
                'sep',
                { label: 'Preview', icon: 'external', action: () => { window.open(`/preview/page/${p.id}`, '_blank', 'noopener'); } },
                { label: 'Copy page link', icon: 'copy', action: () => copyText(site) },
            ];
        }
        const kind = tab === 'sections' ? 'section' : 'layout';
        if (card.dataset.preset) {
            const id = card.dataset.preset;
            return kind === 'section'
                ? [{ label: 'Customise as my section', icon: 'pen', action: () => openUrl(`/dashboard/design/section/new?from=preset:${id}`, 'tab') }]
                : [{ label: 'New page from this layout', icon: 'plus', action: () => openUrl(`/dashboard/design/page/new?from=preset:${id}`, 'tab') }];
        }
        const it = items.find((x) => String(x.id) === card.dataset.item);
        if (!it) return [];
        return [
            { label: 'Edit', icon: 'pen', action: () => openUrl(`/dashboard/design/${kind}/${it.id}`, 'tab') },
            ...(kind === 'layout' ? [{ label: 'New page from this layout', icon: 'plus', action: () => openUrl(`/dashboard/design/page/new?from=${it.id}`, 'tab') }] : []),
            { label: 'Duplicate', icon: 'copy', action: async () => {
                try { await api('/design/library', { method: 'POST', body: { kind, name: it.name + ' (copy)', description: it.description, design: it.design } }); toast('Duplicated'); void load(); } catch (err) { showError(err); }
            } },
            'sep',
            { label: `Delete ${kind}`, icon: 'trash', danger: true, action: async () => {
                if (!(await confirmDelete(it.name))) return;
                try { await api(`/design/library/${it.id}`, { method: 'DELETE' }); toast('Deleted'); void load(); } catch (err) { showError(err); }
            } },
        ];
    }

    const offMenu = contextMenu(body, '.dz-card', (card) => menuFor(card));
    body.addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-more]');
        const card = b?.closest<HTMLElement>('.dz-card');
        if (b && card) { const r = b.getBoundingClientRect(); showMenu(r.right - 220, r.bottom + 4, menuFor(card)); }
    });
    body.addEventListener('keydown', (e) => {
        const card = target(e).closest<HTMLElement>('.dz-card');
        if (card && e.key === 'Enter' && e.target === card) card.querySelector<HTMLAnchorElement>('.dz-card-link')?.click();
    });
    root.querySelector('.tabs')?.addEventListener('click', (e) => {
        const a = target(e).closest<HTMLAnchorElement>('[data-tab]');
        if (!a) return;
        e.preventDefault();
        e.stopPropagation();
        host.navigate(`/dashboard/design?tab=${a.dataset.tab}`, { replace: true });
    });
    host.actions.querySelector('[data-new-page]')?.addEventListener('click', () => void newPage());
    const offs = [on('changed:pages', load), on('changed:design-library', load)];
    void load();
    return () => { offMenu(); offs.forEach((f) => f()); };
}

/** Choose how a new page starts: blank, a built-in layout or a saved one. */
export async function newPage(): Promise<void> {
    let saved: LibItem[] = [];
    try { saved = (await api<{ items: LibItem[] }>('/design/library', { query: { kind: 'layout' } })).items; } catch { /* only built-in */ }
    const options = [
        ...LAYOUTS.map((l) => ({ from: 'preset:' + l.id, name: l.name, description: l.description, design: l.build(), layout: l.layout })),
        ...saved.map((s) => ({ from: String(s.id), name: s.name, description: s.description, design: s.design, layout: (s.design.layout === 'canvas' ? 'canvas' : 'theme') as 'theme' | 'canvas' })),
    ];
    let chosen = '';
    const v = await modal({
        title: 'New page',
        wide: true,
        body: `<p class="muted">Start from a layout. You can change everything afterwards.</p><div class="dz-cards dz-pick">${options.map((o) => `
            <button type="button" class="dz-card" data-from="${esc(o.from)}">${thumb(o.design, o.layout)}<div class="dz-card-body"><strong>${esc(o.name)}</strong><small class="muted">${esc(o.description)}</small></div></button>`).join('')}</div>`,
        actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }],
        onOpen: (dlg) => { requestAnimationFrame(() => scaleThumbs(dlg)); dlg.querySelector('.dz-pick')?.addEventListener('click', (e) => {
            const b = (e.target as Element).closest<HTMLElement>('[data-from]');
            if (b) { chosen = b.dataset.from as string; dlg.close('pick'); }
        }); },
    });
    if (v === 'pick' && chosen) openUrl(`/dashboard/design/page/new?from=${encodeURIComponent(chosen)}`, 'tab');
}

/** Thumbnails show a 1280px-wide page scaled to the card. */
function scaleThumbs(el: ParentNode): void {
    el.querySelectorAll<HTMLElement>('.dz-thumb').forEach((t) => t.style.setProperty('--s', String((t.clientWidth || 300) / 1280)));
}
