/*
 * Penrook Markdown editor.
 *
 * A plain <textarea> with a formatting toolbar, keyboard shortcuts,
 * paste/drag-and-drop image upload, a media picker and a live preview that
 * is rendered by the server (so it matches the published page exactly).
 *
 *   const ed = createEditor(container, { value, onChange, onSave });
 *   ed.value  /  ed.setValue(text)  /  ed.insert(text)  /  ed.destroy()
 */
import { api, upload, toast, showError, debounce, esc, $, target } from './ui.js';
import { icon } from './icons.js';
import type { MediaItem } from './ui.js';
import { pickMedia } from './views/media.js';
import { splitter } from './resize.js';

const TOOLS: ('|' | [string, string, string])[] = [
    ['h2', 'Heading', 'H2'], ['h3', 'Subheading', 'H3'], '|',
    ['bold', 'Bold (Ctrl+B)', '<b>B</b>'], ['italic', 'Italic (Ctrl+I)', '<i>I</i>'], ['strike', 'Strikethrough', '<s>S</s>'], ['code', 'Inline code', '&lt;/&gt;'], '|',
    ['link', 'Link (Ctrl+K)', icon('link', 16)], ['quote', 'Quote', icon('quote', 16)], ['ul', 'Bulleted list', icon('list', 16)], ['ol', 'Numbered list', icon('list-ordered', 16)], ['task', 'Checklist', icon('list-checks', 16)], '|',
    ['image', 'Image or video from library', icon('image', 16)], ['embed', 'YouTube / Vimeo', icon('video', 16)], ['table', 'Table', icon('table', 16)], ['codeblock', 'Code block', icon('code', 16)], ['hr', 'Divider', icon('divider', 16)],
];

export interface EditorOptions {
    value?: string;
    onChange?: (value: string) => void;
    onSave?: (() => void) | null;
    placeholder?: string;
}

export interface Editor {
    readonly value: string;
    setValue(v: string): void;
    insert(text: string): void;
    insertMedia(m: MediaItem): void;
    focus(): void;
    destroy(): void;
}

export function createEditor(root: HTMLElement, { value = '', onChange = () => {}, onSave = null, placeholder = 'Start writing… Markdown and HTML are both fine.' }: EditorOptions = {}): Editor {
    root.classList.add('editor', 'mode-split');
    root.innerHTML = `
        <div class="editor-toolbar" role="toolbar" aria-label="Formatting">
            ${TOOLS.map((t) => t === '|' ? '<span class="sep"></span>' : `<button type="button" class="tool" data-tool="${t[0]}" title="${esc(t[1])}" aria-label="${esc(t[1])}">${t[2]}</button>`).join('')}
            <span class="grow"></span>
            <div class="seg" role="group" aria-label="View">
                <button type="button" data-mode="write">Write</button><button type="button" data-mode="split" class="on">Split</button><button type="button" data-mode="preview">Preview</button>
            </div>
            <button type="button" class="tool" data-tool="full" title="Focus mode" aria-label="Focus mode">${icon('maximize', 16)}</button>
        </div>
        <div class="editor-panes">
            <textarea class="editor-input" spellcheck="true" placeholder="${esc(placeholder)}"></textarea>
            <div class="pane-handle" aria-label="Resize writing and preview panes"></div>
            <div class="editor-preview"><iframe title="Preview" sandbox="allow-same-origin"></iframe></div>
        </div>
        <div class="editor-status"><span data-count>0 words</span><span data-hint>Tip: paste or drop images to upload them.</span></div>`;

    const ta = $<HTMLTextAreaElement>(root, 'textarea');
    const frame = $<HTMLIFrameElement>(root, 'iframe');
    const count = $(root, '[data-count]');
    const hint = $(root, '[data-hint]');
    ta.value = value;

    /* ---- text helpers ---- */
    const sel = () => ({ s: ta.selectionStart, e: ta.selectionEnd, text: ta.value.slice(ta.selectionStart, ta.selectionEnd) });
    function replace(s: number, e: number, text: string, selectFrom: number | null = null, selectTo: number | null = null): void {
        ta.focus();
        ta.setRangeText(text, s, e, 'end');
        if (selectFrom !== null) ta.setSelectionRange(s + selectFrom, s + (selectTo ?? selectFrom));
        changed();
    }
    function wrap(before: string, after = before, fallback = 'text'): void {
        const { s, e, text } = sel();
        const inner = text || fallback;
        replace(s, e, before + inner + after, before.length, before.length + inner.length);
    }
    function linePrefix(prefix: string, numbered = false): void {
        const v = ta.value;
        const start = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
        let end = v.indexOf('\n', ta.selectionEnd);
        if (end === -1) end = v.length;
        const lines = v.slice(start, end).split('\n');
        const allHave = lines.every((l) => l.startsWith(numbered ? '' : prefix) && (!numbered || /^\d+\. /.test(l)));
        const out = lines.map((l, i) => {
            if (allHave) return numbered ? l.replace(/^\d+\. /, '') : l.slice(prefix.length);
            return (numbered ? `${i + 1}. ` : prefix) + l;
        }).join('\n');
        replace(start, end, out, 0, out.length);
    }
    function block(text: string): void {
        const { s, e } = sel();
        const before = ta.value.slice(0, s);
        const pad = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
        replace(s, e, pad + text + '\n\n');
    }
    function insert(text: string): void {
        const { s, e } = sel();
        replace(s, e, text);
    }

    async function chooseMedia() {
        const media = await pickMedia();
        if (!media) return;
        insertMedia(media);
    }
    function insertMedia(m: MediaItem): void {
        const alt = (m.alt || m.original_name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[\[\]]/g, '');
        if (m.type === 'file') insert(`[${alt || 'Download'}](${m.url})`);
        else block(`![${alt}](${m.url})`);
    }

    const actions: Record<string, () => unknown> & { bold: () => void; italic: () => void; link: () => Promise<void> } = {
        h2: () => linePrefix('## '), h3: () => linePrefix('### '),
        bold: () => wrap('**'), italic: () => wrap('_'), strike: () => wrap('~~'), code: () => wrap('`', '`', 'code'),
        link: async () => {
            const { s, e, text } = sel();
            const url = prompt('Link address (https://…)', 'https://');
            if (!url || url === 'https://') return;
            replace(s, e, `[${text || 'link text'}](${url})`, 1, 1 + (text || 'link text').length);
        },
        quote: () => linePrefix('> '), ul: () => linePrefix('- '), ol: () => linePrefix('', true), task: () => linePrefix('- [ ] '),
        image: chooseMedia,
        embed: () => {
            const url = prompt('Paste a YouTube or Vimeo link');
            if (url) block(url.trim());
        },
        table: () => block('| Column | Column |\n| ------ | ------ |\n| Cell   | Cell   |'),
        codeblock: () => { const { text } = sel(); block('```\n' + (text || 'code') + '\n```'); },
        hr: () => block('---'),
        full: () => setFull(!root.classList.contains('fullscreen')),
    };

    $(root, '.editor-toolbar').addEventListener('click', (e) => {
        const tool = target(e).closest<HTMLElement>('[data-tool]');
        if (tool) { actions[tool.dataset.tool || '']?.(); return; }
        const mode = target(e).closest<HTMLElement>('[data-mode]');
        if (mode) setMode(mode.dataset.mode || 'split');
    });

    /** Focus mode covers the screen; the view's container stops containing it meanwhile. */
    function setFull(on: boolean): void {
        root.classList.toggle('fullscreen', on);
        root.closest('.host-body')?.classList.toggle('no-contain', on);
        if (on) ta.focus();
    }

    function setMode(mode: string): void {
        root.classList.remove('mode-write', 'mode-split', 'mode-preview');
        root.classList.add('mode-' + mode);
        root.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
        if (mode !== 'write') refreshPreview();
        try { localStorage.setItem('penrook-editor-mode', mode); } catch { /* ignore */ }
    }

    ta.addEventListener('keydown', (e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); actions.bold(); }
        else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); actions.italic(); }
        else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); actions.link(); }
        else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); onSave && onSave(); }
        else if (e.key === 'Escape' && root.classList.contains('fullscreen')) { e.preventDefault(); setFull(false); }
        else if (e.key === 'Tab' && !e.shiftKey && !mod) { e.preventDefault(); insert('    '); }
        else if (e.key === 'Enter' && !e.shiftKey && !mod) {
            // Continue lists automatically.
            const v = ta.value;
            const lineStart = v.lastIndexOf('\n', ta.selectionStart - 1) + 1;
            const line = v.slice(lineStart, ta.selectionStart);
            const m = line.match(/^(\s*)([-*+] \[[ x]\] |[-*+] |(\d+)\. |> )/);
            if (!m) return;
            e.preventDefault();
            if (line.trim() === m[2].trim()) { replace(lineStart, ta.selectionStart, ''); return; } // empty item ends the list
            let marker = m[2];
            if (m[3]) marker = `${Number(m[3]) + 1}. `;
            if (/\[x\]/.test(marker)) marker = marker.replace('[x]', '[ ]');
            insert('\n' + m[1] + marker);
        }
    });

    /* ---- paste / drop uploads ---- */
    async function uploadFiles(files: FileList): Promise<boolean> {
        const list = [...files].filter((f) => /^(image|video|audio)\//.test(f.type) || f.type === 'application/pdf');
        if (!list.length) return false;
        for (const file of list) {
            const token = `![Uploading ${file.name.replace(/[\[\]]/g, '')}…]()`;
            insert(token);
            const fd = new FormData();
            fd.append('files[]', file);
            try {
                const res = await upload<{ items: MediaItem[] }>('/media', fd, (p) => { hint.textContent = `Uploading ${file.name}: ${Math.round(p * 100)}%`; });
                const m = res.items[0];
                const alt = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[\[\]]/g, '');
                ta.value = ta.value.replace(token, m.type === 'file' ? `[${alt}](${m.url})` : `![${alt}](${m.url})`);
                changed();
            } catch (err) {
                ta.value = ta.value.replace(token, '');
                showError(err);
            }
        }
        hint.textContent = 'Upload finished.';
        return true;
    }
    ta.addEventListener('paste', (e) => {
        if (e.clipboardData?.files?.length) { e.preventDefault(); uploadFiles(e.clipboardData.files); }
    });
    ta.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
    ta.addEventListener('dragleave', () => root.classList.remove('drop'));
    ta.addEventListener('drop', (e) => {
        root.classList.remove('drop');
        if (e.dataTransfer?.files?.length) { e.preventDefault(); uploadFiles(e.dataTransfer.files); }
    });

    /* ---- preview ---- */
    let previewToken = 0;
    const PREVIEW_CSS = `body{margin:0;padding:20px 24px;font:17px/1.7 Georgia,'Iowan Old Style',serif;color:#1d1c1a;background:#fff;overflow-wrap:break-word}
        h1,h2,h3{line-height:1.25} img,video,iframe{max-width:100%;border-radius:8px} pre{background:#f4f2ee;padding:12px;border-radius:8px;overflow:auto}
        code{font:.9em ui-monospace,Consolas,monospace;background:#f4f2ee;padding:.1em .3em;border-radius:4px} pre code{background:none;padding:0}
        blockquote{margin:1em 0;padding-left:16px;border-left:3px solid #2f5d50;color:#45423d} table{border-collapse:collapse;width:100%}
        th,td{border:1px solid #e8e4dc;padding:6px 10px} .embed{position:relative;aspect-ratio:16/9}.embed iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
        figure{margin:1em 0} figcaption{text-align:center;color:#77726a;font:14px sans-serif}
        @media (prefers-color-scheme: dark){body{background:#1b1a19;color:#f1eee8}pre,code{background:#2a2826}}`;
    async function refreshPreview() {
        if (root.classList.contains('mode-write')) return;
        const token = ++previewToken;
        try {
            const { html } = await api<{ html: string }>('/markdown/preview', { method: 'POST', body: { content: ta.value } });
            if (token !== previewToken) return;
            const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${PREVIEW_CSS}</style></head><body>${html || '<p style="color:#999">Nothing to preview yet.</p>'}</body></html>`;
            frame.srcdoc = doc;
        } catch (err) {
            if (token === previewToken) frame.srcdoc = `<p style="font:14px sans-serif;color:#b42318;padding:16px">${esc(err instanceof Error ? err.message : err)}</p>`;
        }
    }
    const refreshLater = debounce(refreshPreview, 450);

    function changed() {
        const words = (ta.value.match(/[\p{L}\p{N}']+/gu) || []).length;
        count.textContent = `${words.toLocaleString()} words · ${Math.max(1, Math.round(words / 220))} min read`;
        refreshLater();
        onChange(ta.value);
    }
    ta.addEventListener('input', changed);

    let savedMode = 'split';
    try { savedMode = localStorage.getItem('penrook-editor-mode') || (window.innerWidth < 900 ? 'write' : 'split'); } catch { /* ignore */ }
    setMode(savedMode);
    changed();
    const offPanes = splitter($(root, '.pane-handle'), {
        target: $(root, '.editor-panes'), cssVar: '--split', unit: '%', min: 20, max: 80, initial: 50, key: 'penrook-editor-split',
    });

    return {
        get value() { return ta.value; },
        setValue(v: string) { ta.value = v; changed(); },
        insert,
        insertMedia,
        focus() { ta.focus(); },
        destroy() { previewToken++; offPanes(); setFull(false); },
    };
}

/**
 * The settings column of an editor form (.post-editor with a [data-split] handle) is resizable;
 * the width is shared by every editor. Returns a function that removes the listeners.
 */
export function sideSplitter(form: HTMLElement): () => void {
    const handle = form.querySelector<HTMLElement>('[data-split]');
    if (!handle) return () => {};
    return splitter(handle, { target: form, cssVar: '--side', min: 260, max: 640, initial: 320, key: 'penrook-editor-side', invert: true });
}

/** Escape-free toast helper re-export for views that only import the editor. */
export { toast };
