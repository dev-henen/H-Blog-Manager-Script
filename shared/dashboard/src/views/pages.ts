/* Pages: drag-to-reorder list (menu order) and the page editor (opens in the side panel from the list). */
import { api, html, raw, esc, toast, showError, confirmDialog, timeAgo, statusBadge, $, field, target, skeleton, emit, on, copyText, uid } from '../ui.js';
import type { ViewContext, Cleanup, ViewHost } from '../ui.js';
import { icon } from '../icons.js';
import { createEditor, sideSplitter } from '../editor.js';
import { contextMenu, showMenu } from '../contextmenu.js';
import type { MenuItem } from '../contextmenu.js';
import { openUrl } from '../workspace.js';

interface PageRow { id: number; title: string; slug: string; status: string; show_in_menu: boolean | number; is_system: boolean | number; updated_at: string }
interface Page { id?: number; title: string; slug: string; editor_content: string; status: string; show_in_menu: boolean | number; meta_description: string | null; is_system: boolean | number; updated_at?: string }

export async function render(root: HTMLElement, { params, host }: ViewContext): Promise<Cleanup | void> {
    if (params[0] === 'new') return editor(root, host, null);
    if (params[0] && /^\d+$/.test(params[0])) return editor(root, host, Number(params[0]));
    return list(root, host);
}

async function list(root: HTMLElement, host: ViewHost): Promise<Cleanup> {
    host.setHeader('Pages', `<a class="btn" href="/dashboard/pages/new" data-open="drawer">${icon('plus', 16)} New page</a>`);
    root.innerHTML = `<div class="panel"><p class="muted">Drag pages to change their order in the site menu. Right-click a page for more.</p><ul class="sortable" data-list><li>${skeleton('rows', 5)}</li></ul></div>`;
    const ul = $(root, '[data-list]');
    let rows: PageRow[] = [];

    async function load(): Promise<void> {
        try {
            rows = (await api<{ items: PageRow[] }>('/pages')).items;
            ul.innerHTML = rows.length ? rows.map((p) => html`<li draggable="true" data-id="${p.id}" tabindex="0">
                <span class="handle" aria-hidden="true">${raw(icon('grip', 16))}</span>
                <div class="grow"><a href="/dashboard/pages/${p.id}" data-open="drawer" class="strong">${p.title}</a>
                    <small class="muted">/p/${p.slug} · edited ${timeAgo(p.updated_at)}${p.is_system ? ' · built-in' : ''}</small></div>
                <span class="row-badges">${p.show_in_menu ? html`<span class="badge">in menu</span>` : ''} ${statusBadge(p.status)}</span>
                <span class="row-tools">
                    <a class="btn ghost small" href="/dashboard/pages/${p.id}" data-open="drawer">${raw(icon('pen', 15))}<span class="lbl">Edit</span></a>
                    <a class="icon-btn" href="/p/${p.slug}" target="_blank" rel="noopener" title="View on site" aria-label="View on site">${raw(icon('external', 16))}</a>
                    <button type="button" class="icon-btn" data-more title="More actions" aria-label="More actions">${raw(icon('more', 16))}</button>
                </span></li>`.value).join('')
                : '<li class="empty">No pages yet.</li>';
        } catch (err) { showError(err); }
    }

    const menuFor = (li: HTMLElement): MenuItem[] => {
        const p = rows.find((r) => r.id === Number(li.dataset.id));
        if (!p) return [];
        const url = `/dashboard/pages/${p.id}`;
        const site = new URL(`/p/${p.slug}`, location.origin).href;
        return [
            { label: 'Edit', icon: 'pen', action: () => openUrl(url, 'drawer') },
            { label: 'Edit in new tab', icon: 'tab', action: () => openUrl(url, 'tab') },
            { label: 'Edit in window', icon: 'window', action: () => openUrl(url, 'window') },
            'sep',
            { label: 'View on site', icon: 'external', action: () => { window.open(site, '_blank', 'noopener'); } },
            { label: 'Copy page link', icon: 'copy', action: () => copyText(site) },
            'sep',
            { label: Number(p.show_in_menu) ? 'Remove from menu' : 'Show in menu', icon: 'list', action: () => quickSave(p, { show_in_menu: !Number(p.show_in_menu) }) },
            { label: p.status === 'published' ? 'Unpublish (draft)' : 'Publish', icon: p.status === 'published' ? 'clock' : 'check', action: () => quickSave(p, { status: p.status === 'published' ? 'draft' : 'published' }) },
            ...(Number(p.is_system) ? [] : ['sep' as const, { label: 'Delete page', icon: 'trash', danger: true, action: () => remove(p) }]),
        ];
    };

    /** Change one setting of a page without opening it. */
    async function quickSave(p: PageRow, change: Partial<{ status: string; show_in_menu: boolean }>): Promise<void> {
        try {
            const full = (await api<{ page: Page }>(`/pages/${p.id}`)).page;
            const body = {
                title: full.title, slug: full.slug, content: full.editor_content, status: full.status,
                show_in_menu: !!Number(full.show_in_menu), meta_description: full.meta_description || '', ...change,
            };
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

async function editor(root: HTMLElement, host: ViewHost, id: number | null): Promise<Cleanup | void> {
    host.setHeader(id ? 'Edit page' : 'New page');
    let page: Page = { title: '', slug: '', editor_content: '', status: 'published', show_in_menu: 1, meta_description: '', is_system: 0 };
    if (id) {
        try { page = (await api<{ page: Page }>(`/pages/${id}`)).page; } catch (err) { showError(err); root.innerHTML = '<div class="empty">Page not found.</div>'; return; }
        host.setHeader(page.title || 'Edit page');
    }
    let dirty = false;
    const u = uid('page');
    root.innerHTML = `
        <form class="post-editor" novalidate>
            <div class="post-main">
                <div class="field"><input name="title" class="title-input" placeholder="Page title" value="${esc(page.title)}" aria-label="Title"></div>
                <div class="field" data-editor></div>
            </div>
            <div class="split-handle" data-split aria-label="Resize settings column"></div>
            <aside class="post-side">
                <section class="panel">
                    <h3>Page settings</h3>
                    <div class="field"><label for="${u}status">Status</label><select id="${u}status" name="status"><option value="published">Published</option><option value="draft">Draft</option></select></div>
                    <label class="check-row"><input type="checkbox" name="show_in_menu" ${Number(page.show_in_menu) ? 'checked' : ''}> Show in site menu</label>
                    <div class="field"><label for="${u}slug">URL</label><div class="prefixed"><span>/p/</span><input id="${u}slug" name="slug" value="${esc(page.slug)}" placeholder="auto from title" ${page.is_system ? 'readonly title="Built-in pages keep their URL"' : ''}></div></div>
                    <div class="field"><label for="${u}meta">Meta description</label><textarea id="${u}meta" name="meta_description" rows="3" maxlength="320">${esc(page.meta_description || '')}</textarea></div>
                    <div class="row-actions"><button class="btn" type="submit">${icon('check', 16)} Save page</button>${id ? `<a class="btn ghost" href="/p/${esc(page.slug)}" target="_blank" rel="noopener">${icon('external', 16)} View</a>` : ''}</div>
                </section>
                ${id && !Number(page.is_system) ? `<button type="button" class="btn ghost danger block" data-delete>${icon('trash', 16)} Delete page</button>` : ''}
            </aside>
        </form>`;
    const form = $<HTMLFormElement>(root, 'form');
    const status = field<HTMLSelectElement>(form, 'status');
    const slug = field(form, 'slug');
    status.value = page.status;
    const ed = createEditor($(root, '[data-editor]'), { value: page.editor_content || '', onChange: () => { dirty = true; }, onSave: () => form.requestSubmit() });
    const offSplit = sideSplitter(form);
    dirty = false; // loading the editor is not an edit
    form.addEventListener('input', () => { dirty = true; });
    host.setLeaveGuard((silent) => !dirty || (silent ? false : confirm('You have unsaved changes. Leave anyway?')));

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const body = {
            title: field(form, 'title').value, slug: slug.value, content: ed.value, status: status.value,
            show_in_menu: field(form, 'show_in_menu').checked, meta_description: field<HTMLTextAreaElement>(form, 'meta_description').value,
        };
        try {
            type Saved = { message: string; page: Page & { id: number } };
            const res = id ? await api<Saved>(`/pages/${id}`, { method: 'PUT', body }) : await api<Saved>('/pages', { method: 'POST', body });
            dirty = false;
            toast(res.message);
            emit('changed:pages');
            if (!id) { host.setLeaveGuard(null); host.navigate(`/dashboard/pages/${res.page.id}`, { replace: true }); }
            else { slug.value = res.page.slug; host.setHeader(res.page.title || 'Edit page'); }
        } catch (err) { showError(err, form); }
    });
    root.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete the page "${page.title}"?`, { confirm: 'Delete', danger: true }))) return;
        try { await api(`/pages/${id}`, { method: 'DELETE' }); dirty = false; toast('Page deleted'); emit('changed:pages'); host.done('/dashboard/pages'); } catch (err) { showError(err); }
    });
    return () => { ed.destroy(); offSplit(); };
}
