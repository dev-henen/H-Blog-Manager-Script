/* Pages: drag-to-reorder list (menu order) and the page editor. */
import { api, html, raw, esc, toast, showError, confirmDialog, timeAgo, statusBadge, $, field, target, skeleton } from '../ui.js';
import type { ViewContext, Cleanup } from '../ui.js';

interface PageRow { id: number; title: string; slug: string; status: string; show_in_menu: boolean | number; is_system: boolean | number; updated_at: string }
interface Page { id?: number; title: string; slug: string; editor_content: string; status: string; show_in_menu: boolean | number; meta_description: string | null; is_system: boolean | number; updated_at?: string }
import { setHeader, navigate, setLeaveGuard } from '../app.js';
import { icon } from '../icons.js';
import { createEditor } from '../editor.js';

export async function render(root: HTMLElement, { params }: ViewContext): Promise<Cleanup | void> {
    if (params[0] === 'new') return editor(root, null);
    if (params[0] && /^\d+$/.test(params[0])) return editor(root, Number(params[0]));
    return list(root);
}

async function list(root: HTMLElement): Promise<void> {
    setHeader('Pages', `<a class="btn" href="/dashboard/pages/new" data-nav>${icon('plus', 16)} New page</a>`);
    root.innerHTML = `<div class="panel"><p class="muted">Drag pages to change their order in the site menu.</p><ul class="sortable" data-list><li>${skeleton('rows', 5)}</li></ul></div>`;
    const ul = $(root, '[data-list]');

    async function load(): Promise<void> {
        try {
            const { items } = await api<{ items: PageRow[] }>('/pages');
            ul.innerHTML = items.length ? items.map((p) => html`<li draggable="true" data-id="${p.id}">
                <span class="handle" aria-hidden="true">${raw(icon('grip', 16))}</span>
                <div class="grow"><a href="/dashboard/pages/${p.id}" data-nav class="strong">${p.title}</a>
                    <small class="muted">/p/${p.slug} · edited ${timeAgo(p.updated_at)}${p.is_system ? ' · built-in' : ''}</small></div>
                ${p.show_in_menu ? html`<span class="badge">in menu</span>` : ''} ${statusBadge(p.status)}
                <a class="icon-btn" href="/p/${p.slug}" target="_blank" rel="noopener" title="View" aria-label="View">${raw(icon('external', 16))}</a></li>`.value).join('')
                : '<li class="empty">No pages yet.</li>';
        } catch (err) { showError(err); }
    }

    let dragged: HTMLLIElement | null = null;
    ul.addEventListener('dragstart', (e) => { dragged = target(e).closest('li'); dragged?.classList.add('dragging'); });
    ul.addEventListener('dragover', (e) => {
        e.preventDefault();
        const over = target(e).closest('li');
        if (!dragged || !over || over === dragged) return;
        const r = over.getBoundingClientRect();
        over.parentNode?.insertBefore(dragged, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
    });
    ul.addEventListener('dragend', async () => {
        dragged?.classList.remove('dragging');
        dragged = null;
        const ids = [...ul.querySelectorAll<HTMLLIElement>('li[data-id]')].map((li) => Number(li.dataset.id));
        try { await api('/pages/reorder', { method: 'POST', body: { ids } }); toast('Menu order saved'); } catch (err) { showError(err); }
    });
    load();
}

async function editor(root: HTMLElement, id: number | null): Promise<Cleanup | void> {
    setHeader(id ? 'Edit page' : 'New page');
    let page: Page = { title: '', slug: '', editor_content: '', status: 'published', show_in_menu: 1, meta_description: '', is_system: 0 };
    if (id) {
        try { page = (await api<{ page: Page }>(`/pages/${id}`)).page; } catch (err) { showError(err); root.innerHTML = '<div class="empty">Page not found.</div>'; return; }
    }
    let dirty = false;
    root.innerHTML = `
        <form class="post-editor" novalidate>
            <div class="post-main">
                <div class="field"><input name="title" class="title-input" placeholder="Page title" value="${esc(page.title)}" aria-label="Title"></div>
                <div class="field" data-editor></div>
            </div>
            <aside class="post-side">
                <section class="panel">
                    <h3>Page settings</h3>
                    <div class="field"><label for="status">Status</label><select id="status" name="status"><option value="published">Published</option><option value="draft">Draft</option></select></div>
                    <label class="check-row"><input type="checkbox" name="show_in_menu" ${Number(page.show_in_menu) ? 'checked' : ''}> Show in site menu</label>
                    <div class="field"><label for="slug">URL</label><div class="prefixed"><span>/p/</span><input id="slug" name="slug" value="${esc(page.slug)}" placeholder="auto from title" ${page.is_system ? 'readonly title="Built-in pages keep their URL"' : ''}></div></div>
                    <div class="field"><label for="meta">Meta description</label><textarea id="meta" name="meta_description" rows="3" maxlength="320">${esc(page.meta_description || '')}</textarea></div>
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
    dirty = false; // loading the editor is not an edit
    form.addEventListener('input', () => { dirty = true; });
    setLeaveGuard((silent) => !dirty || (silent ? false : confirm('You have unsaved changes. Leave anyway?')));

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
            if (!id) { setLeaveGuard(null); navigate(`/dashboard/pages/${res.page.id}`, { replace: true }); }
            else slug.value = res.page.slug;
        } catch (err) { showError(err, form); }
    });
    root.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete the page "${page.title}"?`, { confirm: 'Delete', danger: true }))) return;
        try { await api(`/pages/${id}`, { method: 'DELETE' }); dirty = false; toast('Page deleted'); navigate('/dashboard/pages'); } catch (err) { showError(err); }
    });
    return () => { ed.destroy(); setLeaveGuard(null); };
}
