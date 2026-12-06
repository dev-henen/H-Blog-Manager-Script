/* Small UI toolkit for the dashboard: escaping, API client, toasts, dialogs, formatting. */

export const boot = JSON.parse(document.getElementById('boot').textContent);
const csrf = document.querySelector('meta[name="csrf-token"]').content;
export const VERSION = boot.version;

/** Escape text for safe interpolation into HTML template strings. */
export function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Tagged template that escapes every interpolation unless wrapped in raw(). */
export function html(strings, ...values) {
    let out = '';
    strings.forEach((s, i) => {
        out += s;
        if (i < values.length) {
            const v = values[i];
            if (v && v.__raw) out += v.value;
            else if (Array.isArray(v)) out += v.map((x) => (x && x.__raw ? x.value : esc(x))).join('');
            else out += esc(v);
        }
    });
    return { __raw: true, value: out, toString() { return out; } };
}
export const raw = (value) => ({ __raw: true, value: String(value ?? ''), toString() { return this.value; } });

export class ApiError extends Error {
    constructor(message, status, errors = {}) {
        super(message);
        this.status = status;
        this.errors = errors || {};
    }
}

/** JSON API client for /dashboard/api. */
export async function api(path, { method = 'GET', body, form, query, raw: rawResponse } = {}) {
    let url = '/dashboard/api' + path;
    if (query) {
        const params = new URLSearchParams();
        Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') params.set(k, v); });
        const qs = params.toString();
        if (qs) url += '?' + qs;
    }
    const headers = { 'X-CSRF-Token': csrf, Accept: 'application/json' };
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
    if (rawResponse) return res;
    if (res.status === 401) { location.href = '/login'; throw new ApiError('Please log in again', 401); }
    if (res.status === 204) return {};
    let data = {};
    try { data = await res.json(); } catch { /* non-JSON error page */ }
    if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.errors);
    return data;
}

/** Upload with progress (fetch has no upload progress). */
export function upload(path, formData, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/dashboard/api' + path);
        xhr.setRequestHeader('X-CSRF-Token', csrf);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        xhr.onload = () => {
            let data = {};
            try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
            if (xhr.status >= 200 && xhr.status < 300) resolve(data);
            else reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status, data.errors));
        };
        xhr.onerror = () => reject(new ApiError('Network error during upload', 0));
        xhr.send(formData);
    });
}

export function can(ability) {
    return boot.abilities.includes(ability);
}

/* ---- Toasts ---------------------------------------------------------- */
export function toast(message, type = 'ok', ms = 3500) {
    const box = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

/** Show an API error: toast + inline field errors when a form is given. */
export function showError(err, form) {
    if (form) {
        form.querySelectorAll('.field-error').forEach((e) => e.remove());
        form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
        Object.entries(err.errors || {}).forEach(([field, msg]) => {
            if (!msg) return;
            const input = form.querySelector(`[name="${CSS.escape(field)}"]`);
            if (!input) return;
            input.setAttribute('aria-invalid', 'true');
            const p = document.createElement('p');
            p.className = 'field-error';
            p.textContent = msg;
            (input.closest('.field') || input.parentElement).appendChild(p);
        });
    }
    toast(err.message || String(err), 'error', 6000);
}

/* ---- Dialogs ---------------------------------------------------------- */
export function modal({ title, body, actions = [], wide = false, onOpen }) {
    return new Promise((resolve) => {
        const dlg = document.createElement('dialog');
        dlg.className = 'modal' + (wide ? ' wide' : '');
        dlg.innerHTML = `<form method="dialog" class="modal-inner">
            <header><h2>${esc(title)}</h2><button class="icon-btn" value="__close" aria-label="Close">✕</button></header>
            <div class="modal-body">${body && body.__raw ? body.value : (body || '')}</div>
            <footer>${actions.map((a) => `<button class="btn ${esc(a.class || '')}" value="${esc(a.value)}">${esc(a.label)}</button>`).join('')}</footer>
        </form>`;
        document.body.appendChild(dlg);
        dlg.addEventListener('close', () => { const v = dlg.returnValue; dlg.remove(); resolve(v === '__close' ? null : v || null); });
        dlg.showModal();
        if (onOpen) onOpen(dlg);
    });
}

export async function confirmDialog(message, { title = 'Are you sure?', confirm = 'Confirm', danger = false } = {}) {
    const v = await modal({
        title,
        body: html`<p>${message}</p>`,
        actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: confirm, value: 'ok', class: danger ? 'danger' : '' }],
    });
    return v === 'ok';
}

/* ---- Formatting --------------------------------------------------------- */
const tz = boot.site.timezone || 'UTC';
export function parseUtc(value) {
    if (!value) return null;
    return new Date(String(value).replace(' ', 'T') + (String(value).endsWith('Z') ? '' : 'Z'));
}
export function fmtDate(value, withTime = false) {
    const d = parseUtc(value);
    if (!d || isNaN(d)) return '—';
    const opts = { year: 'numeric', month: 'short', day: 'numeric', timeZone: tz };
    if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
    try { return d.toLocaleString(undefined, opts); } catch { return d.toLocaleString(); }
}
export function timeAgo(value) {
    const d = parseUtc(value);
    if (!d) return '—';
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [unit, secs] of units) if (Math.abs(s) >= secs) return rtf.format(-Math.round(s / secs), unit);
    return s >= 0 ? 'just now' : 'in a moment';
}
export function num(n) { return new Intl.NumberFormat().format(n || 0); }
export function short(n) { return new Intl.NumberFormat(undefined, { notation: 'compact' }).format(n || 0); }
export function bytes(n) {
    if (!n) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return (n / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
}

export function debounce(fn, ms = 300) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Collect a form into a plain object (checkboxes => booleans). */
export function formData(form) {
    const out = {};
    for (const el of form.elements) {
        if (!el.name || el.disabled) continue;
        if (el.type === 'checkbox') out[el.name] = el.checked;
        else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
        else if (el.type === 'number') out[el.name] = el.value === '' ? '' : Number(el.value);
        else out[el.name] = el.value;
    }
    return out;
}

/** Pagination control. onPage(n) is called when a page is chosen. */
export function pager(meta, onPage) {
    const wrap = document.createElement('div');
    wrap.className = 'pager';
    if (!meta || meta.pages <= 1) return wrap;
    wrap.innerHTML = `<button class="btn ghost small" data-p="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>← Prev</button>
        <span>Page ${meta.page} of ${meta.pages} · ${num(meta.total)} total</span>
        <button class="btn ghost small" data-p="${meta.page + 1}" ${meta.page >= meta.pages ? 'disabled' : ''}>Next →</button>`;
    wrap.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b && !b.disabled) onPage(Number(b.dataset.p)); });
    return wrap;
}

export function badge(text, kind = '') {
    return html`<span class="badge ${kind}">${text}</span>`;
}

export function statusBadge(status) {
    const kinds = { published: 'green', draft: 'gray', scheduled: 'blue', active: 'green', unsubscribed: 'gray', disabled: 'red', pending: 'blue', sent: 'green', failed: 'red' };
    return badge(status, kinds[status] || '');
}

/** Download a file returned by the API (keeps CSRF/session). */
export async function download(path, fallbackName) {
    const res = await api(path, { raw: true });
    if (!res.ok) {
        let msg = 'Download failed';
        try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
        throw new ApiError(msg, res.status);
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const name = (cd.match(/filename="([^"]+)"/) || [])[1] || fallbackName;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
