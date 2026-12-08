/*
 * Pages: page management. The list (drag to set the menu order), status, menu, address and settings.
 * What a page looks like is made in Design (the page designer); written pages open there too and
 * turn into designs when saved.
 */
import { api, html, raw, esc, toast, showError, confirmDialog, timeAgo, statusBadge, $, field, target, skeleton, emit, on, copyText, uid } from '../ui.js';
import type { ViewContext, Cleanup, ViewHost } from '../ui.js';
import { icon } from '../icons.js';
import { contextMenu, showMenu } from '../contextmenu.js';
import type { MenuItem } from '../contextmenu.js';
import { openUrl } from '../workspace.js';
import { newPage } from './design.js';

interface PageRow { id: number; title: string; slug: string; status: string; show_in_menu: boolean | number; is_system: boolean | number; updated_at: string; designed: number | boolean; layout: string }
interface Page { id: number; title: string; slug: string; status: string; show_in_menu: boolean | number; meta_description: string | null; is_system: boolean | number; updated_at?: string; layout: string; design: unknown }

export async function render(root: HTMLElement, { params, host }: ViewContext): Promise<Cleanup | void> {
    if (params[0] === 'new') { void newPage(); host.done('/dashboard/pages'); return; }
    if (params[0] && /^\d+$/.test(params[0])) return settings(root, host, Number(params[0]));
    return list(root, host);
}

const designUrl = (id: number): string => `/dashboard/design/page/${id}`;

async function list(root: HTMLElement, host: ViewHost): Promise<Cleanup> {
    host.setHeader('Pages', `<button type="button" class="btn" data-new>${icon('plus', 16)} New page</button>`);
    root.innerHTML = `<div class="panel"><p class="muted">Drag pages to change their order in the site menu. Design opens the page designer; right-click a page for more.</p><ul class="sortable" data-list><li>${skeleton('rows', 5)}</li></ul></div>`;
    const ul = $(root, '[data-list]');
    let rows: PageRow[] = [];
    host.actions.querySelector('[data-new]')?.addEventListener('click', () => void newPage());

    async function load(): Promise<void> {
        try {
            rows = (await api<{ items: PageRow[] }>('/pages')).items;
            ul.innerHTML = rows.length ? rows.map((p) => html`<li draggable="true" data-id="${p.id}" tabindex="0">
                <span class="handle" aria-hidden="true">${raw(icon('grip', 16))}</span>
                <div class="grow"><a href="${designUrl(p.id)}" data-open="tab" class="strong">${p.title}</a>
                    <small class="muted">/p/${p.slug} · ${Number(p.designed) ? (p.layout === 'canvas' ? 'designed, full canvas' : 'designed') : 'written'} · edited ${timeAgo(p.updated_at)}${p.is_system ? ' · built-in' : ''}</small></div>
                <span class="row-badges">${p.show_in_menu ? html`<span class="badge">in menu</span>` : ''} ${statusBadge(p.status)}</span>
                <span class="row-tools">
                    <a class="btn ghost small" href="${designUrl(p.id)}" data-open="tab">${raw(icon('design', 15))}<span class="lbl">Design</span></a>
                    <a class="icon-btn" href="/dashboard/pages/${p.id}" data-open="drawer" title="Page settings" aria-label="Page settings">${raw(icon('settings', 16))}</a>
                    <a class="icon-btn" href="/p/${p.slug}" target="_blank" rel="noopener" title="View on site" aria-label="View on site">${raw(icon('external', 16))}</a>
                    <button type="button" class="icon-btn" data-more title="More actions" aria-label="More actions">${raw(icon('more', 16))}</button>
                </span></li>`.value).join('')
                : '<li class="empty">No pages yet.</li>';
        } catch (err) { showError(err); }
    }

    const menuFor = (li: HTMLElement): MenuItem[] => {
        const p = rows.find((r) => r.id === Number(li.dataset.id));
        if (!p) return [];
        const site = new URL(`/p/${p.slug}`, location.origin).href;
        return [
            { label: 'Design', icon: 'design', action: () => openUrl(designUrl(p.id), 'tab') },
            { label: 'Design in window', icon: 'window', action: () => openUrl(designUrl(p.id), 'window') },
            { label: 'Page settings', icon: 'settings', action: () => openUrl(`/dashboard/pages/${p.id}`, 'drawer') },
            'sep',
            { label: 'View on site', icon: 'external', action: () => { window.open(site, '_blank', 'noopener'); } },
            { label: 'Preview (drafts too)', icon: 'eye', action: () => { window.open(`/preview/page/${p.id}`, '_blank', 'noopener'); } },
            { label: 'Copy page link', icon: 'copy', action: () => copyText(site) },
            'sep',
            { label: Number(p.show_in_menu) ? 'Remove from menu' : 'Show in menu', icon: 'list', action: () => quickSave(p, { show_in_menu: !Number(p.show_in_menu) }) },
            { label: p.status === 'published' ? 'Unpublish (draft)' : 'Publish', icon: p.status === 'published' ? 'clock' : 'check', action: () => quickSave(p, { status: p.status === 'published' ? 'draft' : 'published' }) },
            ...(Number(p.is_system) ? [] : ['sep' as const, { label: 'Delete page', icon: 'trash', danger: true, action: () => remove(p) }]),
        ];
    };

    /** Change one setting without touching the page's content. */
    async function quickSave(p: PageRow, change: Partial<{ status: string; show_in_menu: boolean }>): Promise<void> {
        try {
            const full = (await api<{ page: Page }>(`/pages/${p.id}`)).page;
            const body = { title: full.title, slug: full.slug, status: full.status, show_in_menu: !!Number(full.show_in_menu), meta_description: full.meta_description || '', ...change };
            const r = await api<{ message: string }>(`/pages/${p.id}`, { method: 'PUT', body });
            toast(r.message); emit('changed:pages');
        } catch (err) { showError(err); }
    }
    async function remove(p: PageRow): Promise<void> {
        if (!(await confirmDialog(`Delete the page "${p.title}"?`, { confirm: 'Delete', danger: true }))) return;
        try { await api(`/pages/${p.id}`, { method: 'DELETE' }); toast('Page deleted'); emit('changed:pages'); } catch (err) { showError(err); }
    }

    const offMenu = contextMenu(ul, 'li[data-id]', menuFor);
    ul.addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-more]');
        const li = b?.closest<HTMLElement>('li[data-id]');
        if (!b || !li) return;
        const r = b.getBoundingClientRect();
        showMenu(r.right - 220, r.bottom + 4, menuFor(li));
    });
    ul.addEventListener('dblclick', (e) => {
        const li = target(e).closest<HTMLElement>('li[data-id]');
        if (li && !target(e).closest('a, button')) openUrl(`/dashboard/pages/${li.dataset.id}`, 'drawer');
    });
    ul.addEventListener('keydown', (e) => {
        const li = target(e).closest<HTMLElement>('li[data-id]');
        if (li && e.key === 'Enter' && e.target === li) openUrl(`/dashboard/pages/${li.dataset.id}`, 'drawer');
    });

    let dragged: HTMLLIElement | null = null;
    ul.addEventListener('dragstart', (e) => { dragged = target(e).closest('li'); dragged?.classList.add('dragging'); });
    ul.addEventListener('dragover', (e) => {
        if (!dragged) return;
        e.preventDefault();
        const over = target(e).closest('li');
        if (!over || over === dragged) return;
        const r = over.getBoundingClientRect();
        over.parentNode?.insertBefore(dragged, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
    });
    ul.addEventListener('dragend', async () => {
        if (!dragged) return;
        dragged.classList.remove('dragging');
        dragged = null;
        const ids = [...ul.querySelectorAll<HTMLLIElement>('li[data-id]')].map((li) => Number(li.dataset.id));
        try { await api('/pages/reorder', { method: 'POST', body: { ids } }); toast('Menu order saved'); } catch (err) { showError(err); }
    });
    const off = on('changed:pages', load);
    load();
    return () => { off(); offMenu(); };
}

/** Page settings (no content: that is made in Design). */
async function settings(root: HTMLElement, host: ViewHost, id: number): Promise<Cleanup | void> {
    host.setHeader('Page settings');
    root.innerHTML = skeleton('form', 5);
    let page: Page;
    try { page = (await api<{ page: Page }>(`/pages/${id}`)).page; } catch (err) { showError(err); root.innerHTML = '<div class="empty">Page not found.</div>'; return; }
    host.setHeader(page.title || 'Page settings');
    const designed = !!page.design;
    const u = uid('pg');
    let dirty = false;
    root.innerHTML = `
        <form class="panel form page-settings" novalidate>
            <div class="field"><label for="${u}t">Title</label><input id="${u}t" name="title" value="${esc(page.title)}" maxlength="255"></div>
            <div class="field"><label for="${u}s">Address</label><div class="prefixed"><span>/p/</span><input id="${u}s" name="slug" value="${esc(page.slug)}" placeholder="from the title" ${page.is_system ? 'readonly title="Built-in pages keep their address"' : ''}></div></div>
            <div class="field"><label for="${u}st">Status</label><select id="${u}st" name="status"><option value="published">Published</option><option value="draft">Draft</option></select></div>
            <label class="check-row"><input type="checkbox" name="show_in_menu" ${Number(page.show_in_menu) ? 'checked' : ''}> Show in the site menu</label>
            ${designed ? `<div class="field"><label for="${u}l">Layout</label><select id="${u}l" name="layout"><option value="theme">Inside the theme</option><option value="canvas" ${page.layout === 'canvas' ? 'selected' : ''}>Full canvas (the design is the whole page)</option></select></div>` : ''}
            <div class="field"><label for="${u}m">Description for search engines</label><textarea id="${u}m" name="meta_description" rows="3" maxlength="320">${esc(page.meta_description || '')}</textarea></div>
            <div class="row-actions">
                <button class="btn" type="submit">${icon('check', 16)} Save</button>
                <a class="btn ghost" href="${designUrl(id)}" data-open="tab">${icon('design', 16)} ${designed ? 'Open in Design' : 'Design this page'}</a>
                <a class="btn ghost" href="/preview/page/${id}" target="_blank" rel="noopener">${icon('external', 16)} Preview</a>
            </div>
            ${designed ? '' : '<p class="muted small">This page was written as text. Open it in Design to change how it looks; it becomes a design when you save it there.</p>'}
        </form>
        ${Number(page.is_system) ? '' : `<button type="button" class="btn ghost danger" data-delete>${icon('trash', 16)} Delete page</button>`}`;
    const form = $<HTMLFormElement>(root, 'form');
    field<HTMLSelectElement>(form, 'status').value = page.status;
    form.addEventListener('input', () => { dirty = true; });
    host.setLeaveGuard((silent) => !dirty || (silent ? false : confirm('You have unsaved changes. Leave anyway?')));
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const body: Record<string, unknown> = {
            title: field(form, 'title').value, slug: field(form, 'slug').value, status: field<HTMLSelectElement>(form, 'status').value,
            show_in_menu: field(form, 'show_in_menu').checked, meta_description: field<HTMLTextAreaElement>(form, 'meta_description').value,
        };
        if (designed) body.layout = field<HTMLSelectElement>(form, 'layout').value;
        try {
            const r = await api<{ message: string; page: Page }>(`/pages/${id}`, { method: 'PUT', body });
            dirty = false;
            toast(r.message);
            field(form, 'slug').value = r.page.slug;
            host.setHeader(r.page.title);
            emit('changed:pages');
        } catch (err) { showError(err, form); }
    });
    root.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete the page "${page.title}"?`, { confirm: 'Delete', danger: true }))) return;
        try { await api(`/pages/${id}`, { method: 'DELETE' }); dirty = false; toast('Page deleted'); emit('changed:pages'); host.done('/dashboard/pages'); } catch (err) { showError(err); }
    });
}
