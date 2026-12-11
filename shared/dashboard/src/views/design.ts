/*
 * Design: where pages, reusable sections and page layouts are designed.
 *
 *   /dashboard/design                      library (tabs: Pages, Sections, Layouts, Form entries)
 *   /dashboard/design/page/new?from=…      new page (from a layout: preset:<id> or a saved layout's id)
 *   /dashboard/design/page/<id>            design a page
 *   /dashboard/design/section/new|<id>     a reusable section
 *   /dashboard/design/layout/new|<id>      a page layout
 */
import { api, esc, toast, showError, timeAgo, statusBadge, skeleton, target, on, modal, copyText, confirmDialog } from '../ui.js';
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
interface Entry { id: number; form_id: string; form_name: string; page: { id: number; title: string; url: string } | null; data: { label: string; value: string }[]; read: boolean; created_at: string }
interface EntriesResponse { entries: Entry[]; forms: { id: string; name: string; entries: number }[]; unread: number }

interface PageRow { id: number; title: string; slug: string; status: string; designed: number | boolean; layout: string; updated_at: string }

export async function render(root: HTMLElement, { params, query, host }: ViewContext): Promise<Cleanup | void> {
    if (['page', 'section', 'layout'].includes(params[0]) && params[1]) {
        return openDesigner(root, host, params[0] as DocKind, params[1], query);
    }
    return library(root, host, query.get('tab') || 'pages');
}

/** A small live preview of a design. */
function thumb(design: Design, layout: 'theme' | 'canvas' = 'theme', components: Record<number, Design> = {}): string {
    const doc = `<!doctype html><html><head><style>html,body{margin:0;overflow:hidden;background:#fff}body{font:16px/1.5 ui-sans-serif,system-ui,sans-serif;color:#111;width:1280px}</style></head><body>${renderDesign(design, { layout, components })}</body></html>`;
    return `<div class="dz-thumb"><iframe tabindex="-1" aria-hidden="true" loading="lazy" sandbox="" srcdoc="${esc(doc)}"></iframe></div>`;
}

async function library(root: HTMLElement, host: ViewHost, tab: string): Promise<Cleanup> {
    host.setHeader('Design', `<button type="button" class="btn" data-new-page>${icon('plus', 16)} New page</button>`);
    root.innerHTML = `
        <nav class="tabs" aria-label="Design">
            <a href="/dashboard/design?tab=pages" class="${tab === 'pages' ? 'on' : ''}" data-tab="pages">Pages</a>
            <a href="/dashboard/design?tab=sections" class="${tab === 'sections' ? 'on' : ''}" data-tab="sections">Sections</a>
            <a href="/dashboard/design?tab=layouts" class="${tab === 'layouts' ? 'on' : ''}" data-tab="layouts">Layouts</a>
            <a href="/dashboard/design?tab=entries" class="${tab === 'entries' ? 'on' : ''}" data-tab="entries">Form entries <span class="count" data-unread hidden></span></a>
        </nav>
        <p class="muted lead" data-intro></p>
        <div data-body>${skeleton('cards', 6)}</div>`;
    const body = root.querySelector('[data-body]') as HTMLElement;
    const intro = root.querySelector('[data-intro]') as HTMLElement;
    let pages: PageRow[] = [];
    let items: LibItem[] = [];
    let entries: Entry[] = [];
    let formFilter = '';
    const unreadEl = root.querySelector('[data-unread]') as HTMLElement;
    const showUnread = (n: number): void => { unreadEl.textContent = String(n); unreadEl.hidden = n === 0; };

    async function load(): Promise<void> {
        try {
            if (tab === 'entries') {
                intro.textContent = 'What visitors sent with the forms on your designed pages. Add a form to a page in the designer.';
                const r = await api<EntriesResponse>('/forms/entries', { query: { form: formFilter } });
                entries = r.entries;
                showUnread(r.unread);
                const email = (e: Entry): string => e.data.find((d) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.value))?.value || '';
                body.innerHTML = `
                    <div class="panel-head fe-head">
                        <select data-form-filter aria-label="Form"><option value="">All forms</option>${r.forms.map((fm) => `<option value="${esc(fm.id)}" ${fm.id === formFilter ? 'selected' : ''}>${esc(fm.name)} (${fm.entries})</option>`).join('')}</select>
                        ${entries.length ? `<button type="button" class="btn ghost small" data-export>${icon('download', 15)} Download CSV</button>` : ''}
                    </div>
                    <div class="fe-list">${entries.map((e) => `
                        <details class="fe${e.read ? '' : ' unread'}" data-entry="${e.id}">
                            <summary><span class="fe-dot" aria-hidden="true"></span><strong>${esc(e.form_name)}</strong>
                                <span class="fe-sum muted">${esc(e.data.map((d) => d.value).filter(Boolean).join(' · ').slice(0, 140))}</span>
                                <time class="muted small" datetime="${esc(e.created_at)}">${esc(timeAgo(e.created_at))}</time></summary>
                            <dl class="fe-data">${e.data.map((d) => `<dt>${esc(d.label)}</dt><dd>${esc(d.value) || '<span class="muted">(empty)</span>'}</dd>`).join('')}</dl>
                            <div class="fe-actions">
                                ${email(e) ? `<a class="btn small" href="mailto:${esc(email(e))}">${icon('mail', 15)} Reply</a>` : ''}
                                ${e.page ? `<a class="btn ghost small" href="${esc(e.page.url)}" target="_blank" rel="noopener">${icon('external', 15)} ${esc(e.page.title)}</a>` : ''}
                                <button type="button" class="btn ghost small danger" data-delete>${icon('trash', 15)} Delete</button>
                            </div>
                        </details>`).join('') || '<div class="empty">No entries yet.</div>'}</div>`;
                return;
            }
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
                // Saved sections, for drawing linked ones.
                const sections = kind === 'section' ? items : (await api<{ items: LibItem[] }>('/design/library', { query: { kind: 'section' } })).items;
                const comps: Record<number, Design> = Object.fromEntries(sections.map((x) => [x.id, x.design]));
                const presets = kind === 'section' ? SECTIONS.map((s) => ({ id: s.id, name: s.name, description: s.description, design: { version: 1 as const, root: { id: 'root', type: 'frame' as const, style: {}, children: [s.build()] } }, layout: 'theme' as const }))
                    : LAYOUTS.map((l) => ({ id: l.id, name: l.name, description: l.description, design: l.build(), layout: l.layout }));
                body.innerHTML = `
                    <div class="panel-head"><h2 class="section-title">Yours</h2><a class="btn ghost small" href="/dashboard/design/${kind}/new" data-open="tab">${icon('plus', 15)} New ${kind}</a></div>
                    <div class="dz-cards">${items.map((it) => `
                        <article class="dz-card" data-item="${it.id}" tabindex="0">
                            <a href="/dashboard/design/${kind}/${it.id}" data-open="tab" class="dz-card-link" aria-label="Edit ${esc(it.name)}">${thumb(it.design, it.design.layout === 'canvas' ? 'canvas' : 'theme', comps)}</a>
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
                { label: 'Page settings', icon: 'settings', action: () => openUrl(`/dashboard/pages/${p.id}`, 'tab') },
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

    // Form entries: opening one marks it read; delete; filter by form; CSV download.
    body.addEventListener('toggle', (e) => {
        const d = e.target as HTMLDetailsElement;
        if (!d.matches?.('details.fe.unread') || !d.open) return;
        d.classList.remove('unread');
        const it = entries.find((x) => String(x.id) === d.dataset.entry);
        if (it) it.read = true;
        showUnread(Math.max(0, Number(unreadEl.textContent || 0) - 1));
        void api('/forms/entries/read', { method: 'POST', body: { ids: [Number(d.dataset.entry)] } }).catch(showError);
    }, true);
    body.addEventListener('change', (e) => {
        const sel = (e.target as Element).closest<HTMLSelectElement>('[data-form-filter]');
        if (sel) { formFilter = sel.value; void load(); }
    });
    body.addEventListener('click', async (e) => {
        if (target(e).closest('[data-export]')) { downloadCsv(entries); return; }
        const del = target(e).closest('[data-delete]');
        const d = del?.closest<HTMLElement>('[data-entry]');
        if (!del || !d) return;
        if (!(await confirmDialog('Delete this entry? This cannot be undone.', { confirm: 'Delete', danger: true }))) return;
        try { await api(`/forms/entries/${d.dataset.entry}`, { method: 'DELETE' }); toast('Entry deleted'); void load(); } catch (err) { showError(err); }
    });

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
    let comps: Record<number, Design> = {};
    try {
        saved = (await api<{ items: LibItem[] }>('/design/library', { query: { kind: 'layout' } })).items;
        comps = Object.fromEntries((await api<{ items: LibItem[] }>('/design/library', { query: { kind: 'section' } })).items.map((x) => [x.id, x.design]));
    } catch { /* only built-in */ }
    const options = [
        ...LAYOUTS.map((l) => ({ from: 'preset:' + l.id, name: l.name, description: l.description, design: l.build(), layout: l.layout })),
        ...saved.map((s) => ({ from: String(s.id), name: s.name, description: s.description, design: s.design, layout: (s.design.layout === 'canvas' ? 'canvas' : 'theme') as 'theme' | 'canvas' })),
    ];
    let chosen = '';
    const v = await modal({
        title: 'New page',
        wide: true,
        body: `<p class="muted">Start from a layout. You can change everything afterwards.</p><div class="dz-cards dz-pick">${options.map((o) => `
            <button type="button" class="dz-card" data-from="${esc(o.from)}">${thumb(o.design, o.layout, comps)}<div class="dz-card-body"><strong>${esc(o.name)}</strong><small class="muted">${esc(o.description)}</small></div></button>`).join('')}</div>`,
        actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }],
        onOpen: (dlg) => { requestAnimationFrame(() => scaleThumbs(dlg)); dlg.querySelector('.dz-pick')?.addEventListener('click', (e) => {
            const b = (e.target as Element).closest<HTMLElement>('[data-from]');
            if (b) { chosen = b.dataset.from as string; dlg.close('pick'); }
        }); },
    });
    if (v === 'pick' && chosen) openUrl(`/dashboard/design/page/new?from=${encodeURIComponent(chosen)}`, 'tab');
}

/** Form entries as a CSV file: one column per field label, in the order they first appear. */
function downloadCsv(entries: Entry[]): void {
    const labels: string[] = [];
    entries.forEach((e) => e.data.forEach((d) => { if (!labels.includes(d.label)) labels.push(d.label); }));
    const cell = (v: string): string => /[",\n\r]/.test(v) || /^[=+\-@]/.test(v) ? '"' + (/^[=+\-@]/.test(v) ? "'" : '') + v.replace(/"/g, '""') + '"' : v;
    const rows = [['Sent', 'Form', 'Page', ...labels], ...entries.map((e) => [e.created_at, e.form_name, e.page?.title || '', ...labels.map((l) => e.data.find((d) => d.label === l)?.value || '')])];
    const blob = new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'form-entries.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Thumbnails show a 1280px-wide page scaled to the card. */
function scaleThumbs(el: ParentNode): void {
    el.querySelectorAll<HTMLElement>('.dz-thumb').forEach((t) => t.style.setProperty('--s', String((t.clientWidth || 300) / 1280)));
}
