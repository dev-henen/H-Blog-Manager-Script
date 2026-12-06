/*
 * Items of a feature (Downloads, Video…), generic for every collection:
 *   /dashboard/f/<feature>                     first collection's list
 *   /dashboard/f/<feature>/<collection>        list (search, status, parent filter)
 *   /dashboard/f/<feature>/<collection>/new    editor (?parent=<id> preselects the parent)
 *   /dashboard/f/<feature>/<collection>/<id>   editor
 * Screens are built from the collection definition (shared/features/<id>.json).
 */
import { api, html, raw, esc, toast, showError, confirmDialog, timeAgo, short, debounce, pager, statusBadge, boot, $, field, skeleton } from '../ui.js';
import type { Feature, FeatureCollection, PageMeta, ViewContext, Cleanup } from '../ui.js';
import { setHeader, navigate, setLeaveGuard } from '../app.js';
import { icon } from '../icons.js';
import { createEditor } from '../editor.js';
import type { Editor } from '../editor.js';
import { pickMedia } from './media.js';
import { fieldHtml, bindFields, collectFields } from '../fields.js';

interface ItemRow {
    id: number;
    title: string;
    slug: string;
    url: string | null;
    status: string;
    counter: number;
    parent_id: number | null;
    parent_title?: string | null;
    image_raw: string;
    updated_at: string | null;
    fields: Record<string, unknown>;
    editor_content?: string;
    published_at_local?: string;
    sort_order: number;
}

export async function render(root: HTMLElement, { params, query, section }: ViewContext): Promise<Cleanup | void> {
    const feature = (boot.features || []).find((f) => `f/${f.id}` === section);
    if (!feature) {
        root.innerHTML = '<div class="empty">This feature is turned off. Turn it on in Features.</div>';
        return;
    }
    const collection = feature.collections.find((c) => c.id === params[0]) || feature.collections[0];
    const base = `/dashboard/f/${feature.id}/${collection.id}`;
    if (params[1] === 'new') return editor(root, feature, collection, base, null, query);
    if (params[1] && /^\d+$/.test(params[1])) return editor(root, feature, collection, base, Number(params[1]), query);
    return list(root, feature, collection, base, query);
}

/** Tabs between a feature's collections (Apps | Releases). */
function tabs(feature: Feature, current: FeatureCollection): string {
    if (feature.collections.length < 2) return '';
    return `<nav class="tabs" aria-label="${esc(feature.name)}">${feature.collections.map((c) =>
        `<a href="/dashboard/f/${esc(feature.id)}/${esc(c.id)}" data-nav class="${c.id === current.id ? 'on' : ''}">${esc(c.labels.items)}</a>`).join('')}</nav>`;
}

/* ---------------- List ---------------- */
async function list(root: HTMLElement, feature: Feature, c: FeatureCollection, base: string, query: URLSearchParams): Promise<void> {
    setHeader(feature.name, `<a class="btn" href="${esc(base)}/new${query.get('parent') ? '?parent=' + esc(query.get('parent')) : ''}" data-nav>${icon('plus', 16)} New ${esc(c.labels.item.toLowerCase())}</a>`);
    const state = { q: query.get('q') || '', status: '', parent: query.get('parent') || '', page: 1 };
    const parentDef = c.parent ? c.fields.find((f) => f.key === c.parent!.key) : null;
    root.innerHTML = `
        ${tabs(feature, c)}
        <div class="panel">
            <div class="toolbar">
                <input type="search" name="q" placeholder="Search ${esc(c.labels.items.toLowerCase())}…" value="${esc(state.q)}" aria-label="Search">
                <select name="status" aria-label="Status"><option value="">All statuses</option><option value="published">Published</option><option value="draft">Drafts</option></select>
                ${parentDef ? `<select name="parent" aria-label="${esc(parentDef.label)}"><option value="">All ${esc(parentDef.label.toLowerCase())}s</option></select>` : ''}
                ${c.route ? `<a class="btn ghost small" href="${esc(c.route)}" target="_blank" rel="noopener">${icon('external', 16)} View on site</a>` : ''}
            </div>
            <div data-rows>${skeleton('rows', 6)}</div>
            <div data-pager></div>
        </div>`;
    const rows = $(root, '[data-rows]');
    const q = $<HTMLInputElement>(root, 'input[name=q]');
    const status = $<HTMLSelectElement>(root, 'select[name=status]');
    const parentSel = root.querySelector<HTMLSelectElement>('select[name=parent]');
    if (parentSel && parentDef) {
        api<{ items: { id: number; title: string }[] }>(`/items/${parentDef.collection}/options`).then(({ items }) => {
            parentSel.insertAdjacentHTML('beforeend', items.map((o) => `<option value="${o.id}">${esc(o.title)}</option>`).join(''));
            parentSel.value = state.parent;
        }).catch(() => {});
    }

    async function load(): Promise<void> {
        try {
            const res = await api<{ items: ItemRow[]; meta: PageMeta }>(`/items/${c.full_id}`, {
                query: { q: state.q, status: state.status, parent: state.parent, page: state.page },
            });
            rows.innerHTML = res.items.length ? `<table class="table">
                <thead><tr><th>${esc(c.labels.item)}</th>${parentDef ? `<th>${esc(parentDef.label)}</th>` : ''}<th>Status</th>${c.counter ? `<th class="num">${esc(c.counter)}</th>` : ''}<th>Updated</th><th></th></tr></thead>
                <tbody>${res.items.map((it) => html`<tr>
                    <td><a class="strong" href="${base}/${it.id}" data-nav>${it.title}</a></td>
                    ${raw(parentDef ? html`<td class="muted">${it.parent_title || ''}</td>`.value : '')}
                    <td>${statusBadge(it.status)}</td>
                    ${raw(c.counter ? html`<td class="num">${short(it.counter)}</td>`.value : '')}
                    <td class="muted">${timeAgo(it.updated_at)}</td>
                    <td class="num">${raw(it.url && it.status === 'published' ? html`<a class="icon-btn" href="${it.url}" target="_blank" rel="noopener" title="View" aria-label="View">${raw(icon('external', 16))}</a>`.value : '')}</td>
                </tr>`.value).join('')}</tbody></table>`
                : `<div class="empty">No ${esc(c.labels.items.toLowerCase())} yet. <a href="${esc(base)}/new" data-nav>Add the first one</a>.</div>`;
            const p = $(root, '[data-pager]');
            p.replaceChildren(pager(res.meta, (page) => { state.page = page; load(); }));
        } catch (err) { showError(err); rows.innerHTML = '<div class="empty">Could not load.</div>'; }
    }
    q.addEventListener('input', debounce(() => { state.q = q.value.trim(); state.page = 1; load(); }));
    status.addEventListener('change', () => { state.status = status.value; state.page = 1; load(); });
    parentSel?.addEventListener('change', () => { state.parent = parentSel.value; state.page = 1; load(); });
    load();
}

/* ---------------- Editor ---------------- */
async function editor(root: HTMLElement, feature: Feature, c: FeatureCollection, base: string, id: number | null, query: URLSearchParams): Promise<Cleanup | void> {
    setHeader(id ? `Edit ${c.labels.item.toLowerCase()}` : `New ${c.labels.item.toLowerCase()}`);
    let item: ItemRow = { id: 0, title: '', slug: '', url: null, status: 'published', counter: 0, parent_id: null, image_raw: '', updated_at: null, fields: {}, editor_content: '', published_at_local: '', sort_order: 0 };
    if (id) {
        root.innerHTML = skeleton('form', 6);
        try { item = (await api<{ item: ItemRow }>(`/items/${c.full_id}/${id}`)).item; } catch (err) { showError(err); root.innerHTML = '<div class="empty">Not found.</div>'; return; }
    } else {
        c.fields.forEach((f) => { if (f.default !== undefined) item.fields[f.key] = f.default; });
        if (c.parent && query.get('parent')) item.fields[c.parent.key] = Number(query.get('parent'));
    }
    const titleHint = c.title_from.length ? ` (or leave empty to use ${c.title_from.map((k) => c.fields.find((f) => f.key === k)?.label.toLowerCase() || k).join(' + ')})` : '';
    // Collections whose items hang under this one (e.g. an app's releases).
    const childCollections = feature.collections.filter((x) => x.parent && x.parent.collection === c.full_id);
    let dirty = false;
    root.innerHTML = `
        ${tabs(feature, c)}
        <form class="post-editor" novalidate>
            <div class="post-main">
                <div class="field"><input name="title" class="title-input" placeholder="${esc(c.labels.item)} title${esc(titleHint)}" maxlength="255" value="${esc(item.title)}" aria-label="Title" autocomplete="off"></div>
                ${c.body ? `<div class="field"><label>${esc(c.body)}</label><div data-editor></div></div>` : ''}
                ${c.fields.length ? `<section class="panel" data-details><h3>${esc(c.labels.item)} details</h3>${c.fields.map((f) => fieldHtml(f, item.fields[f.key])).join('')}</section>` : ''}
            </div>
            <aside class="post-side">
                <section class="panel">
                    <h3>Publish</h3>
                    <div class="field"><label for="status">Status</label>
                        <select id="status" name="status"><option value="published">Published</option><option value="draft">Draft</option></select></div>
                    <div class="field"><label for="published_at">Date <small>(${esc(boot.site.timezone)})</small></label>
                        <input id="published_at" name="published_at" type="datetime-local" value="${esc(item.published_at_local || '')}"></div>
                    ${c.route ? `<div class="field"><label for="slug">URL</label><div class="prefixed"><span>${esc(c.route)}/</span><input id="slug" name="slug" value="${esc(item.slug)}" placeholder="auto from title"></div></div>` : ''}
                    ${c.order === 'sort' ? `<div class="field"><label for="sort_order">Position</label><input id="sort_order" name="sort_order" type="number" value="${esc(item.sort_order)}"></div>` : ''}
                    <div class="row-actions">
                        <button type="submit" class="btn">${icon('check', 16)} Save</button>
                        ${id && item.url && item.status === 'published' ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(item.url)}">${icon('external', 16)} View</a>` : ''}
                    </div>
                    <p class="muted small" data-saved>${id ? 'Last saved ' + esc(timeAgo(item.updated_at)) : 'Not saved yet'}${c.counter && id ? ` · ${esc(short(item.counter))} ${esc(c.counter.toLowerCase())}` : ''}</p>
                </section>
                ${c.image ? `<section class="panel"><h3>${esc(c.image)}</h3>
                    <input type="hidden" name="image" value="${esc(item.image_raw)}">
                    <div class="cover" data-cover>${item.image_raw ? `<img src="${esc(item.image_raw)}" alt="">` : '<span class="muted small">None</span>'}</div>
                    <div class="row-actions"><button type="button" class="btn ghost small" data-pick-image>Choose…</button><button type="button" class="btn ghost small" data-clear-image>Remove</button></div>
                </section>` : ''}
                ${id && childCollections.length ? `<section class="panel"><h3>Linked</h3>${childCollections.map((cc) =>
                    `<p><a href="/dashboard/f/${esc(feature.id)}/${esc(cc.id)}?parent=${id}" data-nav>${esc(cc.labels.items)}</a> ·
                     <a href="/dashboard/f/${esc(feature.id)}/${esc(cc.id)}/new?parent=${id}" data-nav>Add ${esc(cc.labels.item.toLowerCase())}</a></p>`).join('')}</section>` : ''}
                ${id ? `<button type="button" class="btn ghost danger block" data-delete>${icon('trash', 16)} Delete ${esc(c.labels.item.toLowerCase())}</button>` : ''}
            </aside>
        </form>`;
    const form = $<HTMLFormElement>(root, 'form');
    const status = field<HTMLSelectElement>(form, 'status');
    status.value = item.status;
    const markDirty = (): void => { dirty = true; };
    let ed: Editor | null = null;
    const edBox = root.querySelector<HTMLElement>('[data-editor]');
    if (edBox) {
        ed = createEditor(edBox, { value: item.editor_content || '', onChange: markDirty, onSave: () => form.requestSubmit() });
    }
    dirty = false; // loading the editor is not an edit
    const details = root.querySelector<HTMLElement>('[data-details]');
    if (details) bindFields(details, c.fields, markDirty);
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    setLeaveGuard((silent) => !dirty || (silent ? false : confirm('You have unsaved changes. Leave anyway?')));

    const imageInput = form.elements.namedItem('image') as HTMLInputElement | null;
    root.querySelector('[data-pick-image]')?.addEventListener('click', async () => {
        const m = await pickMedia({ type: 'image' });
        if (m && imageInput) { imageInput.value = m.url; $(root, '[data-cover]').innerHTML = `<img src="${esc(m.url)}" alt="">`; markDirty(); }
    });
    root.querySelector('[data-clear-image]')?.addEventListener('click', () => {
        if (imageInput) { imageInput.value = ''; $(root, '[data-cover]').innerHTML = '<span class="muted small">None</span>'; markDirty(); }
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = (name: string): string => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';
        const body = {
            title: val('title'), slug: val('slug'), status: status.value, published_at: val('published_at'),
            sort_order: val('sort_order') || undefined, image: imageInput?.value || '',
            content: ed ? ed.value : '', fields: collectFields(form, c.fields),
        };
        try {
            type Saved = { message: string; item: ItemRow };
            const res = id ? await api<Saved>(`/items/${c.full_id}/${id}`, { method: 'PUT', body }) : await api<Saved>(`/items/${c.full_id}`, { method: 'POST', body });
            dirty = false;
            toast(res.message);
            if (!id) { setLeaveGuard(null); navigate(`${base}/${res.item.id}`, { replace: true }); return; }
            field(form, 'title').value = res.item.title;
            const slug = form.elements.namedItem('slug') as HTMLInputElement | null;
            if (slug) slug.value = res.item.slug;
            $(root, '[data-saved]').textContent = 'Saved just now';
        } catch (err) { showError(err, form); }
    });
    root.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete "${item.title}"?`, { confirm: 'Delete', danger: true }))) return;
        try { await api(`/items/${c.full_id}/${id}`, { method: 'DELETE' }); dirty = false; toast(`${c.labels.item} deleted`); navigate(base); } catch (err) { showError(err); }
    });
    return () => { ed?.destroy(); setLeaveGuard(null); };
}
