/*
 * Structured field inputs, shared by the post editor (site-type fields) and the feature
 * item editor (collection fields). Inputs are named "fields.<key>" so server validation
 * errors (keyed the same way) land next to them.
 */
import { api, esc, $, target } from './ui.js';
import { icon } from './icons.js';
import { pickMedia } from './views/media.js';
function mediaThumbs(urls, accept) {
    return urls.map((u, i) => `<span class="media-thumb">${accept === 'image' || /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(u)
        ? `<img src="${esc(u)}" alt="">` : `<span class="small">${esc(u.split('/').pop())}</span>`}<button type="button" data-rm-media="${i}" aria-label="Remove">${icon('close', 14)}</button></span>`).join('');
}
/** One input for a field definition. */
export function fieldHtml(f, value) {
    const name = `fields.${f.key}`;
    const id = `fld-${f.key}`;
    const req = f.required ? ' <small>(required)</small>' : '';
    const help = f.help ? `<small class="help">${esc(f.help)}</small>` : '';
    const v = value ?? '';
    let input;
    switch (f.type) {
        case 'bool':
            return `<div class="field"><label class="check-row"><input type="checkbox" id="${id}" name="${name}" ${value ? 'checked' : ''}> ${esc(f.label)}</label>${help}</div>`;
        case 'textarea':
            input = `<textarea id="${id}" name="${name}" rows="4">${esc(v)}</textarea>`;
            break;
        case 'list':
            input = `<textarea id="${id}" name="${name}" rows="5" placeholder="One per line">${esc(Array.isArray(v) ? v.join('\n') : v)}</textarea>`;
            break;
        case 'number':
            input = `<input id="${id}" name="${name}" type="number" step="any" value="${esc(v)}"${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}>`;
            break;
        case 'url':
            input = `<input id="${id}" name="${name}" type="url" placeholder="https://…" value="${esc(v)}">`;
            break;
        case 'date':
            input = `<input id="${id}" name="${name}" type="date" value="${esc(v)}">`;
            break;
        case 'datetime':
            input = `<input id="${id}" name="${name}" type="datetime-local" value="${esc(v)}">`;
            break;
        case 'select':
            input = `<select id="${id}" name="${name}"><option value="">—</option>${(f.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
            break;
        case 'relation':
            // Options are filled in by bindFields() from /items/<collection>/options.
            input = `<select id="${id}" name="${name}" data-relation="${esc(f.collection || '')}" data-value="${esc(v)}"><option value="">Loading…</option></select>`;
            break;
        case 'media':
        case 'gallery': {
            const urls = f.type === 'gallery' ? (Array.isArray(v) ? v.map(String) : []) : (v ? [String(v)] : []);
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
/** Media pickers and relation options for the fields inside `root`. */
export function bindFields(root, defs, onChange) {
    root.addEventListener('click', async (e) => {
        const box = target(e).closest('[data-media-field]');
        if (!box)
            return;
        const def = defs.find((x) => x.key === box.dataset.mediaField);
        if (!def)
            return;
        const hidden = $(box, 'input[type=hidden]');
        const urls = def.type === 'gallery' ? JSON.parse(hidden.value || '[]') : (hidden.value ? [hidden.value] : []);
        const rm = target(e).closest('[data-rm-media]');
        if (target(e).closest('[data-pick]')) {
            const m = await pickMedia({ type: def.accept === 'any' || !def.accept ? '' : def.accept });
            if (!m)
                return;
            if (def.type === 'gallery')
                urls.push(m.url);
            else
                urls.splice(0, urls.length, m.url);
        }
        else if (rm) {
            urls.splice(Number(rm.dataset.rmMedia), 1);
        }
        else
            return;
        hidden.value = def.type === 'gallery' ? JSON.stringify(urls) : (urls[0] || '');
        $(box, '[data-thumbs]').innerHTML = mediaThumbs(urls, def.accept);
        onChange();
    });
    root.querySelectorAll('select[data-relation]').forEach(async (sel) => {
        try {
            const { items } = await api(`/items/${sel.dataset.relation}/options`);
            const current = sel.dataset.value || '';
            sel.innerHTML = '<option value="">—</option>' + items.map((o) => `<option value="${o.id}" ${String(o.id) === current ? 'selected' : ''}>${esc(o.title)}</option>`).join('');
            if (!items.length)
                sel.innerHTML = '<option value="">Nothing to choose yet</option>';
        }
        catch {
            sel.innerHTML = '<option value="">Could not load</option>';
        }
    });
}
/** Current values of the fields in a form, ready to send as `fields`. */
export function collectFields(form, defs) {
    const out = {};
    defs.forEach((def) => {
        const el = form.elements.namedItem(`fields.${def.key}`);
        if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement))
            return;
        if (def.type === 'bool' && el instanceof HTMLInputElement)
            out[def.key] = el.checked;
        else if (def.type === 'gallery')
            out[def.key] = JSON.parse(el.value || '[]');
        else
            out[def.key] = el.value;
    });
    return out;
}
