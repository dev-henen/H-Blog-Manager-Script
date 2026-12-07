/* Media library: grid, filters, drag-and-drop upload with progress, details, picker. */
import { api, upload, html, raw, esc, toast, showError, confirmDialog, modal, bytes, fmtDate, debounce, pager, can, $, target, skeleton, copyText } from '../ui.js';
import { contextMenu } from '../contextmenu.js';
import type { MediaItem, PageMeta, ViewContext } from '../ui.js';

type MediaType = '' | 'image' | 'video' | 'audio' | 'file';
import { icon } from '../icons.js';

function tile(m: MediaItem, selectable = false): string {
    const thumb = m.type === 'image'
        ? `<img src="${esc(m.url)}" alt="${esc(m.alt)}" loading="lazy">`
        : m.type === 'video'
            ? `<video src="${esc(m.url)}#t=0.5" preload="metadata" muted></video><span class="kind">${icon('play', 12)} video</span>`
            : `<div class="file-icon">${esc((m.path.split('.').pop() || '').toUpperCase())}</div>`;
    return `<button type="button" class="media-tile${selectable ? ' selectable' : ''}" data-id="${m.id}" title="${esc(m.original_name)}">
        ${thumb}<span class="media-name">${esc(m.original_name || m.path)}</span></button>`;
}

/** Uploads files from an <input> or a drop event; resolves with stored items. */
async function uploadFiles(files: FileList, progressEl: HTMLProgressElement): Promise<MediaItem[]> {
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files[]', f));
    progressEl.hidden = false;
    try {
        const res = await upload<{ message: string; errors?: string[]; items?: MediaItem[] }>('/media', fd, (p) => { progressEl.value = p; });
        toast(res.message);
        (res.errors || []).forEach((e) => toast(e, 'error', 7000));
        return res.items || [];
    } catch (err) {
        showError(err);
        return [];
    } finally {
        progressEl.hidden = true;
        progressEl.value = 0;
    }
}

function libraryMarkup() {
    return `
        <div class="toolbar">
            <div class="seg" role="group" aria-label="Type">
                <button type="button" data-type="" class="on">All</button><button type="button" data-type="image">Images</button>
                <button type="button" data-type="video">Video</button><button type="button" data-type="audio">Audio</button><button type="button" data-type="file">Files</button>
            </div>
            <input type="search" class="search" placeholder="Search files…" aria-label="Search files">
            <label class="btn">${icon('upload', 16)} Upload<input type="file" multiple hidden accept="image/*,video/*,audio/*,.pdf,.zip,.txt,.csv,.docx,.xlsx,.pptx"></label>
        </div>
        <progress class="upload-progress" max="1" value="0" hidden></progress>
        <div class="dropzone" data-drop>
            <div class="media-grid" data-grid></div>
            <p class="drop-hint">Drop files anywhere here to upload</p>
        </div>
        <div data-pager></div>`;
}

/** Wire a library UI inside `root`. onPick(media) turns it into a picker. */
function mountLibrary(root: HTMLElement, { onPick = null, type = '' }: { onPick?: ((m: MediaItem) => void) | null; type?: MediaType } = {}): { reload: () => Promise<void> } {
    root.innerHTML = libraryMarkup();
    const grid = $(root, '[data-grid]');
    const state: { type: string; q: string; page: number; items: MediaItem[] } = { type, q: '', page: 1, items: [] };
    const progress = $<HTMLProgressElement>(root, '.upload-progress');

    async function load(): Promise<void> {
        grid.innerHTML = skeleton('cards', 8);
        try {
            const res = await api<PageMeta & { items: MediaItem[] }>('/media', { query: { type: state.type, q: state.q, page: state.page, per_page: 40 } });
            state.items = res.items;
            grid.innerHTML = res.items.length ? res.items.map((m) => tile(m, !!onPick)).join('') : '<div class="empty">No files yet. Upload some, or drop them here.</div>';
            $(root, '[data-pager]').replaceChildren(pager(res, (p) => { state.page = p; load(); }));
        } catch (err) { showError(err); }
    }

    root.querySelectorAll<HTMLElement>('[data-type]').forEach((b) => {
        b.classList.toggle('on', b.dataset.type === state.type);
        b.addEventListener('click', () => {
            state.type = b.dataset.type || ''; state.page = 1;
            root.querySelectorAll('[data-type]').forEach((x) => x.classList.toggle('on', x === b));
            load();
        });
    });
    const search = $<HTMLInputElement>(root, '.search');
    search.addEventListener('input', debounce(() => { state.q = search.value; state.page = 1; load(); }));
    const fileInput = $<HTMLInputElement>(root, 'input[type=file]');
    fileInput.addEventListener('change', async () => {
        if (!fileInput.files) return;
        const items = await uploadFiles(fileInput.files, progress);
        fileInput.value = '';
        if (items.length) { state.page = 1; await load(); if (onPick && items.length === 1) onPick(items[0]); }
    });
    const drop = $(root, '[data-drop]');
    drop.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
    drop.addEventListener('dragleave', (e) => { if (!(e.relatedTarget instanceof Node && drop.contains(e.relatedTarget))) drop.classList.remove('over'); });
    drop.addEventListener('drop', async (e) => {
        e.preventDefault(); drop.classList.remove('over');
        if (e.dataTransfer?.files.length && (await uploadFiles(e.dataTransfer.files, progress)).length) { state.page = 1; load(); }
    });
    grid.addEventListener('click', (e) => {
        const t = target(e).closest<HTMLElement>('.media-tile');
        if (!t) return;
        const m = state.items.find((x) => String(x.id) === t.dataset.id);
        if (!m) return;
        if (onPick) onPick(m); else details(m, load);
    });
    if (!onPick) {
        contextMenu(grid, '.media-tile', (t) => {
            const m = state.items.find((x) => String(x.id) === t.dataset.id);
            if (!m) return [];
            const absolute = location.origin + m.url;
            const markdown = m.type === 'file' ? `[${m.original_name}](${m.url})` : `![${m.alt || ''}](${m.url})`;
            return [
                { label: 'Details and alt text', icon: 'pen', action: () => details(m, load) },
                { label: 'Open file', icon: 'external', action: () => { window.open(absolute, '_blank', 'noopener'); } },
                'sep',
                { label: 'Copy URL', icon: 'copy', action: () => copyText(absolute, 'URL') },
                { label: 'Copy Markdown', icon: 'code', action: () => copyText(markdown, 'Markdown') },
                'sep',
                { label: 'Delete file', icon: 'trash', danger: true, action: async () => {
                    if (!(await confirmDialog(`Delete "${m.original_name}"? Posts that use it will show a broken image.`, { confirm: 'Delete', danger: true }))) return;
                    try { await api(`/media/${m.id}`, { method: 'DELETE' }); toast('File deleted'); load(); } catch (err) { showError(err); }
                } },
            ];
        });
    }
    load();
    return { reload: load };
}

async function details(m: MediaItem, reload: () => void): Promise<void> {
    const preview = m.type === 'image' ? `<img src="${esc(m.url)}" alt="">`
        : m.type === 'video' ? `<video src="${esc(m.url)}" controls preload="metadata"></video>`
            : m.type === 'audio' ? `<audio src="${esc(m.url)}" controls></audio>` : '';
    const absolute = location.origin + m.url;
    const markdown = m.type === 'file' ? `[${m.original_name}](${m.url})` : `![${m.alt || ''}](${m.url})`;
    let alt = m.alt;
    const result = await modal({
        title: m.original_name || 'File',
        wide: true,
        body: html`<div class="media-detail">
            <div class="media-preview">${raw(preview)}</div>
            <div class="form">
                <dl class="facts"><dt>Type</dt><dd>${m.mime}</dd><dt>Size</dt><dd>${bytes(m.size)}</dd>
                ${m.width ? html`<dt>Dimensions</dt><dd>${m.width} × ${m.height}</dd>` : ''}<dt>Uploaded</dt><dd>${fmtDate(m.created_at, true)}</dd></dl>
                <div class="field"><label>Alt text <small>(describes the image for screen readers and SEO)</small></label><input name="alt" value="${m.alt}" form="none"></div>
                <div class="field"><label>URL</label><div class="copy-row"><input readonly value="${absolute}"><button type="button" class="btn ghost small" data-copy="${absolute}">Copy</button></div></div>
                <div class="field"><label>Markdown</label><div class="copy-row"><input readonly value="${markdown}"><button type="button" class="btn ghost small" data-copy="${markdown}">Copy</button></div></div>
            </div></div>`,
        actions: [{ label: 'Delete', value: 'delete', class: 'danger ghost' }, { label: 'Save', value: 'save' }],
        onOpen: (dlg) => {
            const altInput = $<HTMLInputElement>(dlg, 'input[name=alt]');
            altInput.addEventListener('input', () => { alt = altInput.value; });
            dlg.addEventListener('click', (e) => {
                const c = target(e).closest<HTMLElement>('[data-copy]');
                if (c) { e.preventDefault(); navigator.clipboard.writeText(c.dataset.copy || ''); toast('Copied'); }
            });
        },
    });
    if (result === 'save') {
        try { await api(`/media/${m.id}`, { method: 'PUT', body: { alt } }); toast('Saved'); reload(); } catch (err) { showError(err); }
    } else if (result === 'delete') {
        if (await confirmDialog(`Delete "${m.original_name}"? Posts that use it will show a broken image.`, { confirm: 'Delete', danger: true })) {
            try { await api(`/media/${m.id}`, { method: 'DELETE' }); toast('File deleted'); reload(); } catch (err) { showError(err); }
        }
    }
}

/** Open the library as a picker. Resolves with a media item or null. */
export function pickMedia({ type = '' }: { type?: MediaType } = {}): Promise<MediaItem | null> {
    return new Promise((resolve) => {
        let picked: MediaItem | null = null;
        modal({
            title: 'Insert media',
            wide: true,
            body: '<div data-picker class="picker"></div>',
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }],
            onOpen: (dlg) => {
                mountLibrary($(dlg, '[data-picker]'), {
                    type,
                    onPick: (m) => { picked = m; dlg.close('pick'); },
                });
            },
        }).then(() => resolve(picked));
    });
}

export async function render(root: HTMLElement, { host }: ViewContext): Promise<void> {
    host.setHeader('Media');
    root.innerHTML = '<div class="panel" data-lib></div>';
    mountLibrary($(root, '[data-lib]'));
    if (!can('manage_media')) toast('You can delete only the files you uploaded.', 'info');
}
