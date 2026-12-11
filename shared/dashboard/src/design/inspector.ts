/*
 * Page designer: the properties panel. Shows the selected layer's settings for the current screen size;
 * on tablet and phone, edits become overrides (marked, and can be reset). render() rebuilds the panel
 * (selection or screen size changed); sync() refreshes values in place (so typing keeps focus).
 */
import { esc } from '../ui.js';
import { icon } from '../icons.js';
import type { DNode, Style, FormField, FieldKind } from './render.js';
import { Store, find, parentOf, mergedStyle, setStyle, overrides, parentLayout, label, remapMarks, TYPE_LABELS } from './model.js';
import type { Mark } from './model.js';
import { DESIGN_ICONS } from './icon-set.js';
import { DESIGN_FONTS } from './font-set.js';

export interface InspectorHooks {
    pickImage(): Promise<string | null>;
    canHtml: boolean;
    /** Settings of the page/section/layout when nothing is selected. */
    docPanel(el: HTMLElement): void;
    /** "Save as section", "Wrap in frame"… from the multi-selection panel. */
    action(name: string): void;
}

type Ctl =
    | { k: 'num'; key: keyof Style; label: string; min?: number; max?: number; step?: number; unit?: string }
    | { k: 'select'; key: keyof Style; label: string; options: [string, string][] }
    | { k: 'seg'; key: keyof Style; label: string; options: [string, string, string?][] }
    | { k: 'toggle'; key: keyof Style; label: string }
    | { k: 'color'; key: keyof Style; label: string }
    | { k: 'size'; key: 'w' | 'h'; label: string }
    | { k: 'box'; key: 'padding'; label: string }
    | { k: 'align' }
    | { k: 'image'; key: 'bgImage'; label: string };

/** Align (and, for three or more layers, distribute) buttons for layers in a free frame. */
function alignBar(distribute: boolean, label = 'Align'): string {
    const b = (cmd: string, ic: string, title: string): string => `<button type="button" data-act="${cmd}" title="${title}" aria-label="${title}">${icon(ic, 16)}</button>`;
    return `<div class="dz-field"><label>${label}</label><div class="dz-align-bar" role="group" aria-label="Align">
        ${b('align-left', 'align-left', 'Align left (Alt+A)')}${b('align-hcenter', 'align-hcenter', 'Centre horizontally (Alt+H)')}${b('align-right', 'align-right', 'Align right (Alt+D)')}
        <span class="dz-sep"></span>${b('align-top', 'align-top', 'Align top (Alt+W)')}${b('align-vcenter', 'align-vcenter', 'Centre vertically (Alt+V)')}${b('align-bottom', 'align-bottom', 'Align bottom (Alt+S)')}
        ${distribute ? `<span class="dz-sep"></span>${b('dist-h', 'dist-h', 'Space evenly across')}${b('dist-v', 'dist-v', 'Space evenly down')}` : ''}</div></div>`;
}

const resetBtn = (key: string): string => `<button type="button" class="dz-reset" data-reset="${key}" title="Use the larger screen's value">${icon('undo', 12)}</button>`;
const resetAll = (count: number): string => `<button type="button" class="link" data-reset-all>Reset ${count} change${count > 1 ? 's' : ''}</button>`;

const FONT_OPTS: [string, string][] = [['', 'Theme font'], ['sans', 'Sans-serif (system)'], ['serif', 'Serif (system)'], ['mono', 'Monospace (system)'], ...Object.entries(DESIGN_FONTS).map(([id, f]): [string, string] => [id, f.name])];
const WEIGHTS: [string, string][] = [['', 'Default'], ['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']];

export class Inspector {
    readonly el: HTMLElement;

    constructor(private readonly store: Store, private readonly hooks: InspectorHooks) {
        this.el = document.createElement('div');
        this.el.className = 'dz-inspector';
        this.el.addEventListener('input', (e) => this.onInput(e, false));
        this.el.addEventListener('change', (e) => this.onInput(e, true));
        this.el.addEventListener('click', (e) => this.onClick(e));
    }

    private get node(): DNode | null { return this.store.selection.length === 1 ? this.store.first : null; }

    render(): void {
        const sel = this.store.selected;
        if (!sel.length) { this.el.innerHTML = ''; this.hooks.docPanel(this.el); return; }
        if (sel.length > 1) {
            const p0 = parentLayout(this.store.root, sel[0].id, this.store.bp);
            const sameFree = p0 === 'free' && sel.every((x) => parentOf(this.store.root, x.id)?.id === parentOf(this.store.root, sel[0].id)?.id);
            this.el.innerHTML = `<div class="dz-sec"><h4>${sel.length} layers selected</h4>
                ${sameFree ? alignBar(sel.length >= 3) : ''}
                <div class="dz-row-btns">
                    <button type="button" class="btn ghost small" data-act="wrap">${icon('frame', 15)} Wrap in frame</button>
                    <button type="button" class="btn ghost small" data-act="duplicate">${icon('copy', 15)} Duplicate</button>
                    <button type="button" class="btn ghost small danger" data-act="delete">${icon('trash', 15)} Delete</button>
                </div></div>`;
            return;
        }
        const n = sel[0];
        const bp = this.store.bp;
        const ovr = overrides(n, bp);
        const isRoot = n.id === 'root';
        const pl = isRoot ? '' : parentLayout(this.store.root, n.id, bp);
        const parts: string[] = [];

        parts.push(`<div class="dz-sec dz-head">
            <div class="dz-type">${esc(isRoot ? 'Page frame' : TYPE_LABELS[n.type])}</div>
            ${isRoot ? '' : `<input class="dz-name" data-prop="name" value="${esc(n.name || '')}" placeholder="${esc(label(n))}" aria-label="Layer name">`}
            ${bp !== 'desktop' ? `<p class="dz-note">${icon(bp, 14)} Changes apply to ${bp === 'tablet' ? 'tablets and phones' : 'phones'} only.
                ${ovr.length ? resetAll(ovr.length) : ''}</p>` : ''}
        </div>`);

        // Content
        const content: string[] = [];
        if (n.type === 'text') {
            content.push(field('Text', `<textarea data-prop="text" rows="3">${esc(n.text || '')}</textarea>`));
            content.push(field('Kind', select('tag', [['p', 'Paragraph'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['h4', 'Heading 4'], ['h5', 'Heading 5'], ['h6', 'Heading 6'], ['div', 'Plain block']], n.tag || 'p', 'data-prop')));
        }
        if (n.type === 'button') content.push(field('Label', `<input data-prop="text" value="${esc(n.text || '')}">`));
        if (n.type === 'image') {
            content.push(`<div class="dz-img">${n.src ? `<img src="${esc(n.src)}" alt="">` : ''}<button type="button" class="btn ghost small" data-pick="src">${icon('image', 15)} Choose image</button></div>`);
            content.push(field('Image address', `<input data-prop="src" value="${esc(n.src || '')}" placeholder="/uploads/…">`));
            content.push(field('Alt text', `<input data-prop="alt" value="${esc(n.alt || '')}" placeholder="Describe the picture">`));
        }
        if (n.type === 'icon') {
            content.push(`<div class="dz-field"><label>Icon</label><input type="search" class="dz-icon-filter" placeholder="Find an icon" aria-label="Find an icon">
                <div class="dz-icons" role="listbox" aria-label="Icons">${Object.entries(DESIGN_ICONS).map(([name, shapes]) => `<button type="button" role="option" data-icon="${name}" class="${n.icon === name ? 'on' : ''}" aria-selected="${n.icon === name}" title="${name === 'x-social' ? 'X (Twitter)' : name}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg></button>`).join('')}</div></div>`);
            content.push(field('Label for screen readers', `<input data-prop="alt" value="${esc(n.alt || '')}" placeholder="Leave empty if it is decoration">`));
        }
        if (n.type === 'component') {
            content.push(`<p class="help">This is linked to the saved section${n.name ? ` <strong>${esc(n.name)}</strong>` : ''}: it shows the section as it is now, on every page that uses it. Change it in the section itself.</p>
                <div class="dz-acts"><button type="button" class="btn ghost small" data-act="edit-section">${icon('pen', 15)} Edit section</button>
                <button type="button" class="btn ghost small" data-act="unlink">${icon('unlink', 15)} Unlink, keep a copy</button></div>`);
        }
        if (n.type === 'form') {
            const kinds: [string, string][] = [['text', 'Short text'], ['email', 'Email'], ['tel', 'Phone'], ['textarea', 'Long text'], ['select', 'Choice'], ['checkbox', 'Tick box']];
            const fields = n.fields || [];
            content.push(`<div class="dz-field"><label>Fields</label><div class="dz-ff-list">${fields.map((fl, i) => `
                <div class="dz-ff" data-i="${i}">
                    <div class="dz-ff-top"><input data-ff="label" value="${esc(fl.label)}" placeholder="Label" aria-label="Field label">
                        <button type="button" class="icon-btn" data-ff-act="up" title="Move up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('arrow-up', 14)}</button>
                        <button type="button" class="icon-btn" data-ff-act="down" title="Move down" aria-label="Move down" ${i === fields.length - 1 ? 'disabled' : ''}>${icon('arrow-down', 14)}</button>
                        <button type="button" class="icon-btn" data-ff-act="remove" title="Remove field" aria-label="Remove field">${icon('trash', 14)}</button></div>
                    <div class="dz-ff-row"><select data-ff="kind" aria-label="Kind">${kinds.map(([v, l]) => `<option value="${v}" ${fl.kind === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
                        <label class="check-row"><input type="checkbox" data-ff="required" ${fl.required ? 'checked' : ''}> Required</label></div>
                    ${fl.kind === 'select' ? `<textarea data-ff="options" rows="3" placeholder="One choice per line" aria-label="Choices">${esc((fl.options || []).join('\n'))}</textarea>`
                        : fl.kind === 'checkbox' ? '' : `<input data-ff="placeholder" value="${esc(fl.placeholder || '')}" placeholder="Hint inside the field (optional)" aria-label="Hint">`}
                </div>`).join('')}</div>
                <button type="button" class="btn ghost small" data-ff-act="add">${icon('plus', 15)} Add field</button></div>`);
            content.push(field('Button', `<input data-prop="submit" value="${esc(n.submit || '')}" placeholder="Send">`));
            content.push(field('Message after sending', `<textarea data-prop="success" rows="2">${esc(n.success || '')}</textarea>`));
            content.push(`<label class="check-row"><input type="checkbox" data-prop="notify" ${n.notify ? 'checked' : ''}> Email the site's admins about each entry</label>
                <p class="help">Entries are listed in Design, Form entries.</p>`);
        }
        if (n.type === 'video') content.push(field('Video link', `<input data-prop="url" value="${esc(n.url || '')}" placeholder="YouTube, Vimeo, Twitch or /uploads/clip.mp4">`));
        if (n.type === 'html') content.push(field('HTML code', `<textarea data-prop="html" rows="8" class="mono" ${this.hooks.canHtml ? '' : 'readonly'}>${esc(n.html || '')}</textarea>`));
        if (['frame', 'text', 'image', 'button', 'icon'].includes(n.type) && !isRoot) {
            content.push(field('Link', `<input data-prop="href" value="${esc(n.href || '')}" placeholder="https://… or /p/about">`));
            content.push(`<label class="check-row"><input type="checkbox" data-prop="newTab" ${n.newTab ? 'checked' : ''}> Open in a new tab</label>`);
        }
        if (n.type === 'frame' && !isRoot) {
            content.push(field('HTML element', select('tag', [['div', 'Box (div)'], ['section', 'Section'], ['header', 'Header'], ['footer', 'Footer'], ['nav', 'Navigation'], ['aside', 'Aside'], ['article', 'Article'], ['main', 'Main']], n.tag || 'div', 'data-prop')));
            if (this.store.root.children?.some((c) => c.id === n.id)) {
                content.push(`<label class="check-row"><input type="checkbox" data-prop="bleed" ${n.bleed ? 'checked' : ''}> Full window width (inside the theme)</label>`);
            }
        }
        if (content.length) parts.push(sec('Content', content.join('')));

        // Layout of a frame
        if (n.type === 'frame') {
            const s = mergedStyle(n, bp);
            const rows: Ctl[] = [
                { k: 'seg', key: 'layout', label: 'Layout', options: [['col', 'Column', 'layout-col'], ['row', 'Row', 'layout-row'], ['grid', 'Grid', 'layout-grid'], ['free', 'Free', 'layout-free']] },
            ];
            if (s.layout === 'grid') rows.push({ k: 'num', key: 'columns', label: 'Columns', min: 1, max: 12 });
            if (s.layout !== 'free') rows.push({ k: 'num', key: 'gap', label: 'Gap', min: 0, max: 400, unit: 'px' }, { k: 'align' });
            if (s.layout === 'row') rows.push({ k: 'toggle', key: 'wrap', label: 'Wrap onto new lines' });
            if (s.layout === 'row' || s.layout === 'free') rows.push({ k: 'select', key: 'stack', label: 'Stack as a column on', options: [['phone', 'Phones'], ['tablet', 'Tablets and phones'], ['never', 'Never']] });
            rows.push({ k: 'box', key: 'padding', label: 'Padding' }, { k: 'toggle', key: 'clip', label: 'Clip content' });
            parts.push(sec('Layout', rows.map((c) => this.ctl(n, c, ovr)).join('')));
        }

        // Size and position
        const size: Ctl[] = [];
        if (!isRoot) size.push({ k: 'size', key: 'w', label: 'Width' }, { k: 'size', key: 'h', label: 'Height' });
        else size.push({ k: 'num', key: 'maxW', label: 'Content width', min: 0, max: 10000, unit: 'px' }, { k: 'size', key: 'h', label: 'Height' });
        let sizeHtml = size.map((c) => this.ctl(n, c, ovr)).join('');
        if (pl === 'free') sizeHtml += alignBar(false, 'In its frame');
        if (pl === 'free') sizeHtml += `<div class="dz-pair">${this.ctl(n, { k: 'num', key: 'x', label: 'X', unit: 'px' }, ovr)}${this.ctl(n, { k: 'num', key: 'y', label: 'Y', unit: 'px' }, ovr)}</div>`;
        sizeHtml += `<details class="dz-more"><summary>Minimum and maximum</summary><div class="dz-pair">${this.ctl(n, { k: 'num', key: 'minW', label: 'Min W', unit: 'px' }, ovr)}${isRoot ? '' : this.ctl(n, { k: 'num', key: 'maxW', label: 'Max W', unit: 'px' }, ovr)}</div>
            <div class="dz-pair">${this.ctl(n, { k: 'num', key: 'minH', label: 'Min H', unit: 'px' }, ovr)}${this.ctl(n, { k: 'num', key: 'maxH', label: 'Max H', unit: 'px' }, ovr)}</div></details>`;
        parts.push(sec(pl === 'free' ? 'Size and position' : 'Size', sizeHtml));

        // Text
        if (n.type === 'text' || n.type === 'button') {
            const t: Ctl[] = [
                { k: 'select', key: 'font', label: 'Font', options: FONT_OPTS },
                { k: 'num', key: 'size', label: 'Size', min: 6, max: 240, unit: 'px' },
                { k: 'select', key: 'weight', label: 'Weight', options: WEIGHTS },
                { k: 'num', key: 'lh', label: 'Line height', min: 0.5, max: 4, step: 0.05 },
                { k: 'num', key: 'ls', label: 'Letter spacing', min: -10, max: 40, step: 0.1, unit: 'px' },
                { k: 'color', key: 'color', label: 'Colour' },
                { k: 'seg', key: 'align', label: 'Align', options: [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Justify']] },
            ];
            let html = t.map((c) => this.ctl(n, c, ovr)).join('');
            html += `<div class="dz-toggles">${this.ctl(n, { k: 'toggle', key: 'italic', label: 'Italic' }, ovr)}${this.ctl(n, { k: 'toggle', key: 'upper', label: 'Capitals' }, ovr)}${this.ctl(n, { k: 'toggle', key: 'underline', label: 'Underline' }, ovr)}</div>`;
            if (n.type === 'text' || n.type === 'button') html += this.ctl(n, { k: 'box', key: 'padding', label: 'Padding' }, ovr);
            parts.push(sec('Text', html));
        }
        if (n.type === 'form') parts.push(sec('Form', this.ctl(n, { k: 'num', key: 'gap', label: 'Space between fields', min: 0, max: 400, unit: 'px' }, ovr)
            + this.ctl(n, { k: 'box', key: 'padding', label: 'Padding' }, ovr)
            + this.ctl(n, { k: 'color', key: 'color', label: 'Text colour' }, ovr)
            + this.ctl(n, { k: 'color', key: 'accent', label: 'Button colour' }, ovr)));
        if (n.type === 'icon') parts.push(sec('Icon', this.ctl(n, { k: 'num', key: 'size', label: 'Size', min: 6, max: 240, unit: 'px' }, ovr) + this.ctl(n, { k: 'color', key: 'color', label: 'Colour' }, ovr)));
        if (n.type === 'image') parts.push(sec('Picture', this.ctl(n, { k: 'seg', key: 'fit', label: 'Fit', options: [['cover', 'Fill'], ['contain', 'Fit'], ['fill', 'Stretch']] }, ovr)));

        // Appearance
        const look: Ctl[] = [{ k: 'color', key: 'bg', label: 'Background' }];
        if (n.type === 'frame') look.push({ k: 'image', key: 'bgImage', label: 'Background image' });
        look.push(
            { k: 'num', key: 'radius', label: 'Corner radius', min: 0, max: 999, unit: 'px' },
            { k: 'num', key: 'borderW', label: 'Border', min: 0, max: 50, unit: 'px' },
            { k: 'color', key: 'borderC', label: 'Border colour' },
            { k: 'select', key: 'shadow', label: 'Shadow', options: [['', 'None'], ['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']] },
            { k: 'num', key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.05 },
        );
        parts.push(sec('Appearance', look.map((c) => this.ctl(n, c, ovr)).join('')));

        // Visibility
        if (!isRoot) {
            const shown = mergedStyle(n, bp).show !== false;
            parts.push(sec('Visibility', `<label class="check-row ${ovr.includes('show') ? 'ovr' : ''}"><input type="checkbox" data-key="show" data-kind="toggle" ${shown ? 'checked' : ''}>
                Show on ${bp === 'desktop' ? 'desktops (and smaller, unless changed there)' : bp === 'tablet' ? 'tablets' : 'phones'}</label>`));
        }
        this.el.innerHTML = parts.join('');
        this.el.dataset.for = `${n.id}:${bp}:${mergedStyle(n, bp).layout}:${n.type}`;
    }

    /** Refresh values in place after a change (keeps focus and caret in the field being edited). */
    sync(): void {
        const n = this.node;
        if (!n) { if (!this.store.selection.length) return; this.render(); return; }
        const structure = this.el.dataset.for !== `${n.id}:${this.store.bp}:${mergedStyle(n, this.store.bp).layout}:${n.type}`;
        if (structure) { this.render(); this.el.dataset.for = `${n.id}:${this.store.bp}:${mergedStyle(n, this.store.bp).layout}:${n.type}`; return; }
        const s = mergedStyle(n, this.store.bp) as Record<string, unknown>;
        const active = this.el.ownerDocument.activeElement;
        this.el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-key]').forEach((input) => {
            if (input === active) return;
            const key = input.dataset.key as string;
            const v = s[key];
            const kind = input.dataset.kind;
            if (kind === 'toggle' && input instanceof HTMLInputElement) input.checked = key === 'show' ? v !== false : !!v;
            else if (kind === 'size-mode') input.value = typeof v === 'number' ? 'fixed' : String(v ?? 'hug');
            else if (kind === 'size-num') input.value = typeof v === 'number' ? String(v) : '';
            else if (kind === 'box') input.value = String(((v as number[] | undefined) || [0, 0, 0, 0])[Number(input.dataset.i)] ?? 0);
            else if (kind === 'color-text') input.value = String(v ?? '');
            else if (kind === 'color') input.value = toHex6(String(v ?? '#ffffff'));
            else input.value = v == null ? '' : String(v);
        });
        this.el.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-prop]').forEach((input) => {
            if (input === active || input instanceof HTMLSelectElement) return;
            const key = input.dataset.prop as keyof DNode;
            if (input instanceof HTMLInputElement && input.type === 'checkbox') input.checked = !!n[key];
            else input.value = String(n[key] ?? '');
        });
        const ovr = overrides(n, this.store.bp);
        this.el.querySelectorAll<HTMLElement>('[data-row]').forEach((row) => {
            const on = ovr.includes(row.dataset.row as string);
            row.classList.toggle('ovr', on);
            // A field row's label carries the reset button while it is overridden.
            const lab = row.classList.contains('dz-field') ? row.querySelector(':scope > label') : null;
            const btn = lab?.querySelector('[data-reset]');
            if (on && lab && !btn) lab.insertAdjacentHTML('beforeend', resetBtn(row.dataset.row as string));
            else if (!on) btn?.remove();
        });
        const note = this.el.querySelector('.dz-note');
        if (note) {
            note.querySelector('[data-reset-all]')?.remove();
            if (ovr.length) note.insertAdjacentHTML('beforeend', resetAll(ovr.length));
        }
    }

    /* ------------------------------------------------------------ controls */

    private ctl(n: DNode, c: Ctl, ovr: string[]): string {
        const s = mergedStyle(n, this.store.bp) as Record<string, unknown>;
        if (c.k === 'align') {
            const ax = String(s.ax ?? 'start'), ay = String(s.ay ?? 'start');
            const cells = ['start', 'center', 'end'].flatMap((y) => ['start', 'center', 'end'].map((x) =>
                `<button type="button" class="dz-a${ax === x && ay === y ? ' on' : ''}" data-align="${x},${y}" title="${y === 'start' ? 'Top' : y === 'end' ? 'Bottom' : 'Middle'} ${x === 'start' ? 'left' : x === 'end' ? 'right' : 'centre'}"><span></span></button>`)).join('');
            return `<div class="dz-field ${ovr.includes('ax') || ovr.includes('ay') ? 'ovr' : ''}" data-row="ax"><label>Align children</label>
                <div class="dz-alignrow"><div class="dz-align9">${cells}</div>
                <label class="check-row"><input type="checkbox" data-key="spread" data-kind="toggle" ${s.spread ? 'checked' : ''}> Space between</label></div></div>`;
        }
        const key = c.key as string;
        const o = ovr.includes(key) ? ' ovr' : '';
        const v = s[key];
        let input = '';
        switch (c.k) {
            case 'num':
                input = `<div class="dz-num"><input type="number" data-key="${key}" data-kind="num" value="${v == null ? '' : esc(v)}" ${c.min != null ? `min="${c.min}"` : ''} ${c.max != null ? `max="${c.max}"` : ''} step="${c.step ?? 1}">${c.unit ? `<span>${c.unit}</span>` : ''}</div>`;
                break;
            case 'select':
                input = `<select data-key="${key}" data-kind="select">${c.options.map(([val, l]) => `<option value="${esc(val)}" ${String(v ?? '') === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
                break;
            case 'seg':
                input = `<div class="dz-seg">${c.options.map(([val, l, ic]) => `<button type="button" data-seg="${key}" data-val="${val}" class="${String(v ?? '') === val ? 'on' : ''}" title="${esc(l)}">${ic ? icon(ic, 16) : esc(l)}</button>`).join('')}</div>`;
                break;
            case 'toggle':
                return `<label class="check-row${o}" data-row="${key}"><input type="checkbox" data-key="${key}" data-kind="toggle" ${v ? 'checked' : ''}> ${esc(c.label)}</label>`;
            case 'color': {
                const str = v == null ? '' : String(v);
                input = `<div class="dz-color"><input type="color" data-key="${key}" data-kind="color" value="${toHex6(str || '#ffffff')}" aria-label="${esc(c.label)}">
                    <input data-key="${key}" data-kind="color-text" value="${esc(str)}" placeholder="${key === 'color' ? 'Theme colour' : 'None'}" spellcheck="false">
                    <button type="button" class="icon-btn" data-clear="${key}" title="Clear" aria-label="Clear">${icon('close', 13)}</button></div>`;
                const swatches = this.themeColors();
                if (swatches.length) input += `<div class="dz-swatches" role="group" aria-label="Theme colours">${swatches.map((sw) => `<button type="button" data-swatch="${key}" data-val="${sw.hex}" style="--sw:${sw.hex}" class="${str.toLowerCase() === sw.hex ? 'on' : ''}" title="${esc(sw.name)} (${sw.hex})" aria-label="Theme colour ${esc(sw.name)}"></button>`).join('')}</div>`;
                break;
            }
            case 'size': {
                const mode = typeof v === 'number' ? 'fixed' : String(v ?? 'hug');
                input = `<div class="dz-size"><select data-key="${key}" data-kind="size-mode"><option value="fill" ${mode === 'fill' ? 'selected' : ''}>Fill</option><option value="hug" ${mode === 'hug' ? 'selected' : ''}>Fit content</option><option value="fixed" ${mode === 'fixed' ? 'selected' : ''}>Fixed</option></select>
                    <div class="dz-num"><input type="number" data-key="${key}" data-kind="size-num" value="${typeof v === 'number' ? v : ''}" min="1" placeholder="auto" ${mode === 'fixed' ? '' : 'disabled'}><span>px</span></div></div>`;
                break;
            }
            case 'box': {
                const b = (v as number[] | undefined) || [0, 0, 0, 0];
                input = `<div class="dz-box">${['Top', 'Right', 'Bottom', 'Left'].map((side, i) => `<label><input type="number" min="0" data-key="${key}" data-kind="box" data-i="${i}" value="${b[i] ?? 0}" aria-label="${side}"><small>${side[0]}</small></label>`).join('')}</div>`;
                break;
            }
            case 'image': {
                const src = v == null ? '' : String(v);
                input = `<div class="dz-bgimg">${src ? `<img src="${esc(src)}" alt="">` : ''}<button type="button" class="btn ghost small" data-pick="bgImage">${icon('image', 15)} ${src ? 'Change' : 'Choose'}</button>${src ? `<button type="button" class="icon-btn" data-clear="bgImage" title="Remove" aria-label="Remove">${icon('close', 13)}</button>` : ''}</div>`
                    + (src ? `<div class="dz-seg dz-mt">${[['cover', 'Fill'], ['contain', 'Fit']].map(([val, l]) => `<button type="button" data-seg="bgFit" data-val="${val}" class="${String(s.bgFit ?? 'cover') === val ? 'on' : ''}">${l}</button>`).join('')}</div>` : '');
                break;
            }
        }
        return `<div class="dz-field${o}" data-row="${key}"><label>${esc(c.label)}${o ? resetBtn(key) : ''}</label>${input}</div>`;
    }

    /* ------------------------------------------------------------- editing */

    private setStyle(patch: Partial<Style>, merge: string): void {
        const n = this.node;
        if (!n) return;
        const id = n.id, bp = this.store.bp;
        this.store.change((d) => { const x = find(d.root, id); if (x) setStyle(x, bp, patch); }, merge ? `insp:${id}:${bp}:${merge}` : '');
    }

    private setProp(key: string, value: unknown, merge: boolean): void {
        const n = this.node;
        if (!n) return;
        const id = n.id;
        this.store.change((d) => {
            const x = find(d.root, id) as unknown as Record<string, unknown> | null;
            if (!x) return;
            if (key === 'text' && x.type === 'text') {
                const marks = remapMarks(String(x.text ?? ''), String(value ?? ''), x.marks as Mark[] | undefined);
                if (marks) x.marks = marks; else delete x.marks;
            }
            if (value === '' || value === false || value == null) { if (key === 'text' || key === 'src' || key === 'alt' || key === 'url' || key === 'html') x[key] = ''; else delete x[key]; }
            else x[key] = value;
        }, merge ? `prop:${id}:${key}` : '');
    }

    private onInput(e: Event, committed: boolean): void {
        const t = e.target as HTMLInputElement;
        if (t.dataset.ff) { this.onField(t, committed); return; }
        if (t.classList.contains('dz-icon-filter')) {
            const q = t.value.trim().toLowerCase();
            this.el.querySelectorAll<HTMLElement>('[data-icon]').forEach((b) => { b.hidden = !!q && !(b.dataset.icon as string).includes(q); });
            return;
        }
        if (t.dataset.prop) {
            const key = t.dataset.prop;
            if (t.type === 'checkbox') { if (committed) this.setProp(key, t.checked, false); return; }
            if (t.tagName === 'SELECT') { if (committed) this.setProp(key, t.value === 'div' && key === 'tag' && this.node?.type === 'frame' ? '' : t.value, false); return; }
            if (!committed || key === 'name') this.setProp(key, t.value, true);
            return;
        }
        const key = t.dataset.key;
        const kind = t.dataset.kind;
        if (!key || !kind) return;
        const n = this.node;
        if (!n) return;
        const s = mergedStyle(n, this.store.bp) as Record<string, unknown>;
        switch (kind) {
            case 'num': {
                if (t.value === '') { if (committed) this.setStyle({ [key]: undefined }, ''); return; }
                const v = Number(t.value);
                if (!Number.isFinite(v)) return;
                const int = !['lh', 'ls', 'opacity'].includes(key);
                this.setStyle({ [key]: int ? Math.round(v) : Math.round(v * 100) / 100 }, key);
                return;
            }
            case 'select': if (committed) this.setStyle({ [key]: t.value === '' ? undefined : (key === 'weight' ? Number(t.value) : t.value) }, ''); return;
            case 'toggle': if (committed) this.setStyle({ [key]: key === 'show' ? t.checked : (t.checked || undefined) }, ''); return;
            case 'color': this.setStyle({ [key]: t.value.toLowerCase() }, key); return;
            case 'color-text': {
                const v = t.value.trim().toLowerCase();
                if (v === '') { if (committed) this.setStyle({ [key]: undefined }, ''); return; }
                if (/^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent)$/.test(v)) this.setStyle({ [key]: v }, key);
                return;
            }
            case 'size-mode': {
                if (!committed) return;
                const el = this.el.querySelector<HTMLElement>(`[data-key="${key}"][data-kind="size-num"]`) as HTMLInputElement | null;
                if (t.value === 'fixed') {
                    const r = this.measure(n.id);
                    this.setStyle({ [key]: Math.max(1, Math.round(key === 'w' ? r.w : r.h) || 100) }, '');
                    if (el) el.disabled = false;
                } else {
                    this.setStyle({ [key]: t.value }, '');
                    if (el) el.disabled = true;
                }
                return;
            }
            case 'size-num': { const v = Math.round(Number(t.value)); if (v > 0) this.setStyle({ [key]: v }, key); return; }
            case 'box': {
                const b = [...((s[key] as number[] | undefined) || [0, 0, 0, 0])] as [number, number, number, number];
                b[Number(t.dataset.i)] = Math.max(0, Math.round(Number(t.value) || 0));
                this.setStyle({ [key]: b }, key);
                return;
            }
        }
    }

    /** A form field's label, kind, required flag, hint or choices changed. */
    private onField(t: HTMLInputElement, committed: boolean): void {
        const n = this.node;
        const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i ?? -1);
        if (!n || n.type !== 'form' || i < 0) return;
        const key = t.dataset.ff as string;
        const isText = key === 'label' || key === 'placeholder' || key === 'options';
        if (isText ? committed : !committed) return; // text applies as you type, the rest on change
        const id = n.id;
        this.store.change((d) => {
            const f = find(d.root, id)?.fields?.[i] as FormField | undefined;
            if (!f) return;
            if (key === 'label') f.label = t.value;
            else if (key === 'placeholder') { if (t.value) f.placeholder = t.value; else delete f.placeholder; }
            else if (key === 'options') f.options = t.value.split('\n').map((o) => o.trim()).filter(Boolean);
            else if (key === 'required') { if (t.checked) f.required = true; else delete f.required; }
            else if (key === 'kind') {
                f.kind = t.value as FieldKind;
                if (f.kind === 'select') f.options = f.options?.length ? f.options : ['First choice', 'Second choice'];
                else delete f.options;
                if (f.kind === 'checkbox' || f.kind === 'select') delete f.placeholder;
            }
        }, isText ? `ff:${id}:${i}:${key}` : '');
        if (key === 'kind') this.render();
    }

    /** Add, move or remove a form field. */
    private fieldAction(act: string, i: number): void {
        const n = this.node;
        if (!n || n.type !== 'form') return;
        const id = n.id;
        this.store.change((d) => {
            const x = find(d.root, id);
            if (!x) return;
            const fields = x.fields = x.fields || [];
            if (act === 'add') {
                let fid = 'field';
                for (let k = 2; fields.some((f) => f.id === fid); k++) fid = 'field' + k;
                fields.push({ id: fid, kind: 'text', label: 'New field' });
            } else if (act === 'remove' && i >= 0) fields.splice(i, 1);
            else if ((act === 'up' || act === 'down') && i >= 0) {
                const j = act === 'up' ? i - 1 : i + 1;
                if (j >= 0 && j < fields.length) [fields[i], fields[j]] = [fields[j], fields[i]];
            }
        });
        this.render();
        if (act === 'add') this.el.querySelector<HTMLInputElement>('.dz-ff:last-child [data-ff="label"]')?.select();
    }

    /** The theme's colours, offered as swatches (from the canvas). */
    themeColors: () => { name: string; hex: string }[] = () => [];

    /** Current size of a layer on the canvas (for switching to a fixed size). */
    measure: (id: string) => { w: number; h: number } = () => ({ w: 0, h: 0 });

    private async onClick(e: Event): Promise<void> {
        const t = e.target as HTMLElement;
        const act = t.closest<HTMLElement>('[data-act]');
        if (act) { this.hooks.action(act.dataset.act as string); return; }
        const seg = t.closest<HTMLElement>('[data-seg]');
        if (seg) { this.setStyle({ [seg.dataset.seg as string]: seg.dataset.val }, ''); return; }
        const al = t.closest<HTMLElement>('[data-align]');
        if (al) { const [ax, ay] = (al.dataset.align as string).split(','); this.setStyle({ ax: ax as Style['ax'], ay: ay as Style['ay'] }, ''); return; }
        const sw = t.closest<HTMLElement>('[data-swatch]');
        if (sw) { this.setStyle({ [sw.dataset.swatch as string]: sw.dataset.val }, ''); this.render(); return; }
        const clear = t.closest<HTMLElement>('[data-clear]');
        if (clear) { this.setStyle({ [clear.dataset.clear as string]: undefined }, ''); this.render(); return; }
        const reset = t.closest<HTMLElement>('[data-reset]');
        if (reset) { e.preventDefault(); this.resetKeys([reset.dataset.reset as string]); return; }
        if (t.closest('[data-reset-all]')) { const n = this.node; if (n) this.resetKeys(overrides(n, this.store.bp)); return; }
        const ffAct = t.closest<HTMLElement>('[data-ff-act]');
        if (ffAct) { this.fieldAction(ffAct.dataset.ffAct as string, Number(ffAct.closest<HTMLElement>('[data-i]')?.dataset.i ?? -1)); return; }
        const ic = t.closest<HTMLElement>('[data-icon]');
        if (ic) {
            this.setProp('icon', ic.dataset.icon, false);
            this.el.querySelectorAll<HTMLElement>('[data-icon]').forEach((b) => { b.classList.toggle('on', b === ic); b.setAttribute('aria-selected', String(b === ic)); });
            return;
        }
        const pick = t.closest<HTMLElement>('[data-pick]');
        if (pick) {
            const url = await this.hooks.pickImage();
            if (!url) return;
            if (pick.dataset.pick === 'src') this.setProp('src', url, false);
            else this.setStyle({ bgImage: url }, '');
            this.render();
        }
    }

    private resetKeys(keys: string[]): void {
        const n = this.node;
        const bp = this.store.bp;
        if (!n || bp === 'desktop') return;
        const id = n.id;
        this.store.change((d) => {
            const x = find(d.root, id);
            if (!x || !x[bp]) return;
            for (const k of keys) delete (x[bp] as Record<string, unknown>)[k];
            if (!Object.keys(x[bp] as object).length) delete x[bp];
        });
        this.render();
    }
}

function sec(title: string, body: string): string {
    return `<details class="dz-sec" open><summary>${esc(title)}</summary><div class="dz-sec-body">${body}</div></details>`;
}
function field(lbl: string, input: string): string {
    return `<div class="dz-field"><label>${esc(lbl)}</label>${input}</div>`;
}
function select(prop: string, options: [string, string][], value: string, attr: string): string {
    return `<select ${attr}="${prop}">${options.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
}
function toHex6(v: string): string {
    if (/^#[0-9a-f]{6}/i.test(v)) return v.slice(0, 7);
    if (/^#[0-9a-f]{3,4}$/i.test(v)) return '#' + v.slice(1, 4).split('').map((c) => c + c).join('');
    return '#ffffff';
}
