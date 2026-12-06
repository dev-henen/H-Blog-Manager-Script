/* Posts: list (search, filters, bulk actions) and the editor (/dashboard/posts/new, /dashboard/posts/:id). */
import { api, html, raw, esc, toast, showError, confirmDialog, fmtDate, timeAgo, short, debounce, pager, can, statusBadge, boot, $, field, target } from '../ui.js';
import type { PageMeta, SiteType, SiteTypeField, ViewContext, Cleanup } from '../ui.js';
import { setHeader, navigate, setLeaveGuard } from '../app.js';
import { icon } from '../icons.js';
import { createEditor } from '../editor.js';
import type { Editor } from '../editor.js';
import { pickMedia } from './media.js';

type Status = 'draft' | 'published' | 'scheduled';

/** A row of GET /posts (PostsController::row). */
interface PostRow {
    id: number;
    title: string;
    slug: string;
    status: Status;
    image: string | null;
    author: string | null;
    featured: boolean;
    views: number;
    tags: string[];
    published_at: string | null;
    updated_at: string;
    can_edit: boolean;
}

/** A post as the editor loads and saves it (GET/PUT /posts/:id). */
interface Post {
    id?: number;
    title: string;
    slug: string;
    editor_content: string;
    excerpt: string | null;
    image: string | null;
    status: Status;
    tags: (string | { name: string })[];
    meta_description: string | null;
    featured: boolean;
    notify_subscribers: boolean | number;
    notified_at?: string | null;
    published_at?: string | null;
    published_at_local: string | null;
    updated_at?: string;
    fields?: Record<string, unknown>;
}

export async function render(root: HTMLElement, { params, query }: ViewContext): Promise<Cleanup | void> {
    if (params[0] === 'new') return editor(root, null);
    if (params[0] && /^\d+$/.test(params[0])) return editor(root, Number(params[0]));
    return list(root, query);
}

const siteType: SiteType = boot.site_type || { slug: 'blog', name: 'Blog', icon: '', description: '', labels: { post: 'Post', posts: 'Posts' }, fields: [], recommended_themes: [] };
const L = siteType.labels;

/* ---------------- List ---------------- */
async function list(root: HTMLElement, query: URLSearchParams): Promise<void> {
    setHeader(L.posts, `<a class="btn" href="/dashboard/posts/new" data-nav>New ${esc(L.post.toLowerCase())}</a>`);
    const state = { q: query.get('q') || '', status: query.get('status') || '', tag: query.get('tag') || '', featured: query.get('featured') || '', order: 'newest', page: 1 };
    root.innerHTML = `
        <div class="panel">
            <div class="toolbar">
                <div class="seg" role="group" aria-label="Status">
                    ${['', 'published', 'draft', 'scheduled'].map((s) => `<button data-status="${s}" class="${state.status === s ? 'on' : ''}">${s ? s[0].toUpperCase() + s.slice(1) : 'All'}</button>`).join('')}
                    <button data-featured="1" class="${state.featured ? 'on' : ''}">${icon('star', 14)} Featured</button>
                </div>
                <input type="search" class="search" placeholder="Search titles…" value="${esc(state.q)}" aria-label="Search posts">
                <select data-order aria-label="Sort">
                    <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="updated">Recently edited</option>
                    <option value="views">Most viewed</option><option value="title">Title A–Z</option>
                </select>
            </div>
            <div class="bulkbar" hidden>
                <span data-selected></span>
                <button class="btn ghost small" data-bulk="publish">Publish</button>
                <button class="btn ghost small" data-bulk="draft">Move to drafts</button>
                ${can('edit_others_posts') ? '<button class="btn ghost small" data-bulk="feature">Feature</button><button class="btn ghost small" data-bulk="unfeature">Unfeature</button>' : ''}
                <button class="btn ghost small danger" data-bulk="delete">Delete</button>
            </div>
            <table class="table">
                <thead><tr><th class="check"><input type="checkbox" data-all aria-label="Select all"></th><th>Title</th><th>Status</th><th class="hide-sm">Tags</th><th class="num hide-sm">Views</th><th class="hide-sm">Date</th><th></th></tr></thead>
                <tbody data-rows><tr><td colspan="7" class="loading">Loading…</td></tr></tbody>
            </table>
            <div data-pager></div>
        </div>`;

    const rows = $(root, '[data-rows]');
    const bulkbar = $(root, '.bulkbar');
    const selectAll = $<HTMLInputElement>(root, '[data-all]');
    const selected = new Set<number>();

    function syncBulk(): void {
        bulkbar.hidden = selected.size === 0;
        $(root, '[data-selected]').textContent = `${selected.size} selected`;
    }

    async function load(): Promise<void> {
        rows.innerHTML = '<tr><td colspan="7" class="loading">Loading…</td></tr>';
        selected.clear(); syncBulk();
        selectAll.checked = false;
        try {
            const res = await api<PageMeta & { items: PostRow[] }>('/posts', { query: { ...state, per_page: 25 } });
            rows.innerHTML = res.items.length ? res.items.map(row).join('') : `<tr><td colspan="7"><div class="empty">No ${esc(L.posts.toLowerCase())} found. <a href="/dashboard/posts/new" data-nav>Add one</a>.</div></td></tr>`;
            $(root, '[data-pager]').replaceChildren(pager(res, (p) => { state.page = p; load(); }));
        } catch (err) { showError(err); }
    }

    function row(p: PostRow): string {
        const date = p.status === 'scheduled' ? html`${raw(icon('clock', 14))} ${fmtDate(p.published_at, true)}` : p.published_at ? fmtDate(p.published_at) : `edited ${timeAgo(p.updated_at)}`;
        return html`<tr data-id="${p.id}">
            <td class="check">${p.can_edit ? html`<input type="checkbox" data-select="${p.id}" aria-label="Select">` : ''}</td>
            <td class="title-cell">
                ${p.image ? html`<img class="thumb" src="${p.image}" alt="" loading="lazy">` : html`<span class="thumb empty-thumb"></span>`}
                <div><a href="/dashboard/posts/${p.id}" data-nav class="strong">${p.title || 'Untitled'}</a>
                <small class="muted">${p.author || '—'}${p.featured ? html` · ${raw(icon('star-filled', 12))} featured` : ''}</small></div>
            </td>
            <td>${statusBadge(p.status)}</td>
            <td class="hide-sm"><span class="tags-inline">${p.tags.slice(0, 3).join(', ')}</span></td>
            <td class="num hide-sm">${short(p.views)}</td>
            <td class="hide-sm nowrap">${date}</td>
            <td class="actions">
                <a class="icon-btn" href="${p.status === 'published' ? '/read/' + p.slug : '/preview/' + p.id}" target="_blank" rel="noopener" title="View" aria-label="View">${raw(icon('external', 16))}</a>
                ${can('edit_others_posts') ? html`<button class="icon-btn" data-feature="${p.id}" title="${p.featured ? 'Unfeature' : 'Feature'}" aria-label="${p.featured ? 'Unfeature' : 'Feature'}">${raw(icon(p.featured ? 'star-filled' : 'star', 16))}</button>` : ''}
            </td></tr>`.value;
    }

    $(root, '.seg').addEventListener('click', (e) => {
        const b = target(e).closest<HTMLButtonElement>('button');
        if (!b) return;
        if (b.dataset.featured !== undefined) { state.featured = state.featured ? '' : '1'; b.classList.toggle('on', !!state.featured); }
        else {
            state.status = b.dataset.status || '';
            root.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x === b));
        }
        state.page = 1; load();
    });
    const search = $<HTMLInputElement>(root, '.search');
    search.addEventListener('input', debounce(() => { state.q = search.value; state.page = 1; load(); }));
    const order = $<HTMLSelectElement>(root, '[data-order]');
    order.addEventListener('change', () => { state.order = order.value; load(); });
    selectAll.addEventListener('change', () => {
        root.querySelectorAll<HTMLInputElement>('[data-select]').forEach((c) => {
            c.checked = selectAll.checked;
            if (c.checked) selected.add(Number(c.dataset.select)); else selected.delete(Number(c.dataset.select));
        });
        syncBulk();
    });
    rows.addEventListener('change', (e) => {
        const c = target(e).closest<HTMLInputElement>('[data-select]');
        if (!c) return;
        if (c.checked) selected.add(Number(c.dataset.select)); else selected.delete(Number(c.dataset.select));
        syncBulk();
    });
    rows.addEventListener('click', async (e) => {
        const f = target(e).closest<HTMLElement>('[data-feature]');
        if (!f) return;
        try { const r = await api<{ message: string }>(`/posts/${f.dataset.feature}/feature`, { method: 'POST' }); toast(r.message); load(); } catch (err) { showError(err); }
    });
    bulkbar.addEventListener('click', async (e) => {
        const b = target(e).closest<HTMLElement>('[data-bulk]');
        if (!b) return;
        const action = b.dataset.bulk;
        if (action === 'delete' && !(await confirmDialog(`Delete ${selected.size} post(s)? This cannot be undone.`, { confirm: 'Delete', danger: true }))) return;
        try { const r = await api<{ message: string }>('/posts/bulk', { method: 'POST', body: { action, ids: [...selected] } }); toast(r.message); load(); } catch (err) { showError(err); }
    });
    load();
}

/* ---------------- Site-type fields ---------------- */
function mediaThumbs(urls: string[], accept: SiteTypeField['accept']): string {
    return urls.map((u, i) => `<span class="media-thumb">${accept === 'image' || /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(u)
        ? `<img src="${esc(u)}" alt="">` : `<span class="small">${esc(u.split('/').pop())}</span>`}<button type="button" data-rm-media="${i}" aria-label="Remove">×</button></span>`).join('');
}

/** One input for a site-type field; named "fields.<key>" so server errors land next to it. */
function fieldHtml(f: SiteTypeField, value: unknown): string {
    const name = `fields.${f.key}`;
    const id = `fld-${f.key}`;
    const req = f.required ? ' <small>(required)</small>' : '';
    const help = f.help ? `<small class="help">${esc(f.help)}</small>` : '';
    const v = value ?? '';
    let input: string;
    switch (f.type) {
        case 'bool':
            return `<div class="field"><label class="check-row"><input type="checkbox" id="${id}" name="${name}" ${value ? 'checked' : ''}> ${esc(f.label)}</label>${help}</div>`;
        case 'textarea': input = `<textarea id="${id}" name="${name}" rows="4">${esc(v)}</textarea>`; break;
        case 'list': input = `<textarea id="${id}" name="${name}" rows="5" placeholder="One per line">${esc(Array.isArray(v) ? v.join('\n') : v)}</textarea>`; break;
        case 'number': input = `<input id="${id}" name="${name}" type="number" step="any" value="${esc(v)}"${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}>`; break;
        case 'url': input = `<input id="${id}" name="${name}" type="url" placeholder="https://…" value="${esc(v)}">`; break;
        case 'date': input = `<input id="${id}" name="${name}" type="date" value="${esc(v)}">`; break;
        case 'datetime': input = `<input id="${id}" name="${name}" type="datetime-local" value="${esc(v)}">`; break;
        case 'select': input = `<select id="${id}" name="${name}"><option value="">—</option>${(f.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`; break;
        case 'media':
        case 'gallery': {
            const urls: string[] = f.type === 'gallery' ? (Array.isArray(v) ? v.map(String) : []) : (v ? [String(v)] : []);
            const stored = f.type === 'gallery' ? JSON.stringify(urls) : (urls[0] || '');
            return `<div class="field" data-media-field="${esc(f.key)}"><label>${esc(f.label)}${req}</label>
                <input type="hidden" name="${name}" value="${esc(stored)}">
                <div class="media-thumbs" data-thumbs>${mediaThumbs(urls, f.accept)}</div>
                <button type="button" class="btn ghost small" data-pick>${f.type === 'gallery' ? 'Add…' : 'Choose…'}</button>${help}</div>`;
        }
        default: input = `<input id="${id}" name="${name}" value="${esc(v)}" autocomplete="off">`;
    }
    return `<div class="field"><label for="${id}">${esc(f.label)}${req}</label>${input}${help}</div>`;
}

/* ---------------- Editor ---------------- */
async function editor(root: HTMLElement, id: number | null): Promise<Cleanup | void> {
    const typeFields = siteType.fields || [];
    setHeader(id ? `Edit ${siteType.labels.post.toLowerCase()}` : `New ${siteType.labels.post.toLowerCase()}`);
    let post: Post = { title: '', slug: '', editor_content: '', excerpt: '', image: '', status: 'draft', tags: [], meta_description: '', featured: false, notify_subscribers: false, published_at_local: '' };
    if (id) {
        root.innerHTML = '<div class="loading">Loading…</div>';
        try { post = (await api<{ post: Post }>(`/posts/${id}`)).post; } catch (err) { showError(err); root.innerHTML = '<div class="empty">Post not found.</div>'; return; }
    }
    const draftKey = `penrook-draft-${id || 'new'}`;
    let dirty = false;
    const fieldValues: Record<string, unknown> = { ...(post.fields || {}) };
    if (!id) typeFields.forEach((f) => { if (f.default !== undefined) fieldValues[f.key] = f.default; });

    root.innerHTML = `
        <form class="post-editor" novalidate>
            <div class="post-main">
                <div class="field"><input name="title" class="title-input" placeholder="${esc(siteType.labels.post)} title" maxlength="255" value="${esc(post.title)}" aria-label="Title" autocomplete="off"></div>
                <div class="field" data-editor></div>
            </div>
            <aside class="post-side">
                <section class="panel">
                    <h3>Publish</h3>
                    <div class="field"><label for="status">Status</label>
                        <select id="status" name="status">
                            <option value="draft">Draft</option><option value="published">Published</option><option value="scheduled">Scheduled</option>
                        </select></div>
                    <div class="field" data-when><label for="published_at">Publish date <small>(${esc(boot.site.timezone)})</small></label>
                        <input id="published_at" name="published_at" type="datetime-local" value="${esc(post.published_at_local || '')}"></div>
                    <label class="check-row"><input type="checkbox" name="notify_subscribers" ${post.notify_subscribers ? 'checked' : ''} ${post.notified_at ? 'disabled' : ''}>
                        ${post.notified_at ? 'Subscribers were emailed' : 'Email subscribers when published'}</label>
                    ${can('edit_others_posts') ? `<label class="check-row"><input type="checkbox" name="featured" ${post.featured ? 'checked' : ''}> Featured post</label>` : ''}
                    <div class="row-actions">
                        <button type="submit" class="btn" data-save>Save</button>
                        ${id ? `<a class="btn ghost" target="_blank" rel="noopener" href="/preview/${id}">Preview</a>` : ''}
                    </div>
                    <p class="muted small" data-saved>${id ? 'Last saved ' + esc(timeAgo(post.updated_at)) : 'Not saved yet'}</p>
                </section>
                ${typeFields.length ? `<section class="panel" data-details>
                    <h3>${esc(siteType.labels.post)} details</h3>
                    ${typeFields.map((f) => fieldHtml(f, fieldValues[f.key])).join('')}
                </section>` : ''}
                <section class="panel">
                    <h3>Featured image</h3>
                    <div class="cover" data-cover>${post.image ? `<img src="${esc(post.image)}" alt="">` : '<span class="muted small">Uses the first image in the post if empty.</span>'}</div>
                    <input type="hidden" name="image" value="${esc(post.image || '')}">
                    <div class="row-actions"><button type="button" class="btn ghost small" data-pick-cover>Choose…</button><button type="button" class="btn ghost small" data-clear-cover>Remove</button></div>
                </section>
                <section class="panel">
                    <h3>Tags</h3>
                    <div class="field"><div class="tag-input" data-tags></div><small class="muted">Press Enter or comma to add.</small></div>
                </section>
                <section class="panel">
                    <h3>SEO &amp; summary</h3>
                    <div class="field"><label for="slug">URL</label><div class="prefixed"><span>/read/</span><input id="slug" name="slug" value="${esc(post.slug)}" placeholder="auto from title"></div></div>
                    <div class="field"><label for="excerpt">Excerpt <small>(shown on cards)</small></label><textarea id="excerpt" name="excerpt" rows="3" maxlength="1000">${esc(post.excerpt || '')}</textarea></div>
                    <div class="field"><label for="meta">Meta description <small data-meta-count></small></label><textarea id="meta" name="meta_description" rows="3" maxlength="320">${esc(post.meta_description || '')}</textarea></div>
                </section>
                ${id ? '<button type="button" class="btn ghost danger block" data-delete>Delete post</button>' : ''}
            </aside>
        </form>`;

    const form = $<HTMLFormElement>(root, 'form');
    const f = {
        title: field(form, 'title'),
        slug: field(form, 'slug'),
        status: field<HTMLSelectElement>(form, 'status'),
        publishedAt: field(form, 'published_at'),
        notify: field(form, 'notify_subscribers'),
        featured: can('edit_others_posts') ? field(form, 'featured') : null,
        image: field(form, 'image'),
        excerpt: field<HTMLTextAreaElement>(form, 'excerpt'),
        meta: field<HTMLTextAreaElement>(form, 'meta_description'),
    };
    const saveBtn = $<HTMLButtonElement>(root, '[data-save]');
    f.status.value = post.status === 'scheduled' && post.published_at && new Date(post.published_at.replace(' ', 'T') + 'Z') <= new Date() ? 'published' : post.status;
    const whenField = $(root, '[data-when]');
    const saveLabels: Record<string, string> = { draft: 'Save draft', published: 'Publish', scheduled: 'Schedule' };
    const syncWhen = (): void => {
        whenField.hidden = f.status.value === 'draft';
        saveBtn.textContent = f.status.value === 'published' && post.status === 'published' ? 'Update' : saveLabels[f.status.value] || 'Save';
    };
    f.status.addEventListener('change', syncWhen); syncWhen();

    // Tags
    const tags: string[] = (post.tags || []).map((t) => (typeof t === 'string' ? t : t.name));
    const tagBox = $(root, '[data-tags]');
    function drawTags(): void {
        tagBox.innerHTML = tags.map((t, i) => html`<span class="chip">${t}<button type="button" data-rm="${i}" aria-label="Remove ${t}">×</button></span>`.value).join('') + '<input list="tag-options" aria-label="Add tag" placeholder="Add tag">';
        const input = $<HTMLInputElement>(tagBox, 'input');
        // Take the text out of the input before redrawing: removing a focused input that
        // still has text fires "change" again in the middle of the redraw.
        const take = (): string => { const v = input.value; input.value = ''; return v; };
        input.addEventListener('keydown', (e) => {
            if ((e.key === 'Enter' || e.key === ',') && input.value.trim()) { e.preventDefault(); addTag(take()); }
            else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); markDirty(); drawTags(); $(tagBox, 'input').focus(); }
        });
        input.addEventListener('change', () => { if (input.value.trim()) addTag(take()); });
    }
    function addTag(v: string): void {
        v = v.replace(/,/g, '').trim().slice(0, 60);
        if (v && !tags.some((t) => t.toLowerCase() === v.toLowerCase()) && tags.length < 20) { tags.push(v); markDirty(); }
        drawTags(); $(tagBox, 'input').focus();
    }
    tagBox.addEventListener('click', (e) => { const r = target(e).closest<HTMLElement>('[data-rm]'); if (r) { tags.splice(Number(r.dataset.rm), 1); markDirty(); drawTags(); } });
    drawTags();
    api<{ items: { name: string }[] }>('/tags').then(({ items }) => {
        const dl = document.createElement('datalist'); dl.id = 'tag-options';
        dl.innerHTML = items.map((t) => `<option value="${esc(t.name)}">`).join('');
        root.appendChild(dl);
    }).catch(() => {});

    // Cover image
    const cover = $(root, '[data-cover]');
    $(root, '[data-pick-cover]').addEventListener('click', async () => {
        const m = await pickMedia({ type: 'image' });
        if (m) { f.image.value = m.url; cover.innerHTML = `<img src="${esc(m.url)}" alt="">`; markDirty(); }
    });
    $(root, '[data-clear-cover]').addEventListener('click', () => { f.image.value = ''; cover.innerHTML = '<span class="muted small">Uses the first image in the post if empty.</span>'; markDirty(); });

    // Site-type media/gallery fields
    root.querySelector('[data-details]')?.addEventListener('click', async (e) => {
        const box = target(e).closest<HTMLElement>('[data-media-field]');
        if (!box) return;
        const def = typeFields.find((x) => x.key === box.dataset.mediaField);
        if (!def) return;
        const hidden = $<HTMLInputElement>(box, 'input[type=hidden]');
        const urls: string[] = def.type === 'gallery' ? JSON.parse(hidden.value || '[]') : (hidden.value ? [hidden.value] : []);
        const rm = target(e).closest<HTMLElement>('[data-rm-media]');
        if (target(e).closest('[data-pick]')) {
            const m = await pickMedia({ type: def.accept === 'any' || !def.accept ? '' : def.accept });
            if (!m) return;
            if (def.type === 'gallery') urls.push(m.url); else urls.splice(0, urls.length, m.url);
        } else if (rm) {
            urls.splice(Number(rm.dataset.rmMedia), 1);
        } else return;
        hidden.value = def.type === 'gallery' ? JSON.stringify(urls) : (urls[0] || '');
        $(box, '[data-thumbs]').innerHTML = mediaThumbs(urls, def.accept);
        markDirty();
    });
    function collectFields(): Record<string, unknown> {
        const out: Record<string, unknown> = {};
        typeFields.forEach((def) => {
            const el = form.elements.namedItem(`fields.${def.key}`);
            if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return;
            if (def.type === 'bool' && el instanceof HTMLInputElement) out[def.key] = el.checked;
            else if (def.type === 'gallery') out[def.key] = JSON.parse(el.value || '[]');
            else out[def.key] = el.value;
        });
        return out;
    }

    const metaCount = $(root, '[data-meta-count]');
    const syncMeta = (): void => { metaCount.textContent = `(${f.meta.value.length}/160 ideal)`; };
    f.meta.addEventListener('input', syncMeta); syncMeta();

    // Editor + local autosave
    let saved: { content: string; title?: string; at: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { /* ignore */ }
    let ed: Editor | null = null;
    const autosave = debounce(() => {
        if (!ed) return;
        try { localStorage.setItem(draftKey, JSON.stringify({ content: ed.value, title: f.title.value, at: Date.now() })); } catch { /* quota */ }
    }, 800);
    const editorInstance = createEditor($(root, '[data-editor]'), {
        value: post.editor_content || '',
        onChange: () => { markDirty(); autosave(); },
        onSave: () => form.requestSubmit(),
    });
    ed = editorInstance;
    dirty = false; // loading the editor is not an edit
    if (saved && saved.content !== (post.editor_content || '') && saved.at > Date.parse((post.updated_at || '1970-01-01').replace(' ', 'T') + 'Z')) {
        if (await confirmDialog('There is a newer unsaved version of this post in this browser. Restore it?', { title: 'Restore unsaved changes?', confirm: 'Restore' })) {
            editorInstance.setValue(saved.content);
            if (saved.title) f.title.value = saved.title;
        } else localStorage.removeItem(draftKey);
    }

    function markDirty(): void { dirty = true; }
    form.addEventListener('input', (e) => { if ((e.target as HTMLInputElement | null)?.name) markDirty(); });
    setLeaveGuard((silent) => !dirty || (silent ? false : confirm('You have unsaved changes. Leave anyway?')));

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        saveBtn.disabled = true;
        const body: Record<string, unknown> = {
            title: f.title.value,
            slug: f.slug.value,
            content: editorInstance.value,
            excerpt: f.excerpt.value,
            image: f.image.value,
            status: f.status.value,
            published_at: f.publishedAt.value,
            tags,
            meta_description: f.meta.value,
            notify_subscribers: f.notify.checked,
        };
        if (f.featured) body.featured = f.featured.checked;
        if (typeFields.length) body.fields = collectFields();
        try {
            const res = id
                ? await api<{ message: string; post: Post }>(`/posts/${id}`, { method: 'PUT', body })
                : await api<{ message: string; post: Post }>('/posts', { method: 'POST', body });
            dirty = false;
            localStorage.removeItem(draftKey);
            toast(res.message);
            if (!id) { setLeaveGuard(null); navigate(`/dashboard/posts/${res.post.id}`, { replace: true }); return; }
            post = res.post;
            f.slug.value = post.slug;
            $(root, '[data-saved]').textContent = 'Saved just now';
            syncWhen();
        } catch (err) { showError(err, form); } finally { saveBtn.disabled = false; }
    });

    root.querySelector('[data-delete]')?.addEventListener('click', async () => {
        if (!(await confirmDialog(`Delete "${post.title}"? This cannot be undone.`, { confirm: 'Delete', danger: true }))) return;
        try { await api(`/posts/${id}`, { method: 'DELETE' }); dirty = false; localStorage.removeItem(draftKey); toast('Post deleted'); navigate('/dashboard/posts'); } catch (err) { showError(err); }
    });

    if (!id) f.title.focus();
    return () => { editorInstance.destroy(); setLeaveGuard(null); };
}
