/* Small UI toolkit for the dashboard: escaping, API client, toasts, dialogs, formatting. */
import { icon } from './icons.js';
/** querySelector that throws a clear error instead of returning null. */
export function $(root, selector) {
    const el = root.querySelector(selector);
    if (!el)
        throw new Error(`Dashboard bug: element not found: ${selector}`);
    return el;
}
/** Named control of a form, typed (form.elements.namedItem). */
export function field(form, name) {
    const el = form.elements.namedItem(name);
    if (!el)
        throw new Error(`Dashboard bug: form field not found: ${name}`);
    return el;
}
/** The element an event came from, for delegated handlers. */
export function target(e) {
    return (e.target instanceof Element ? e.target : document.body);
}
export const boot = JSON.parse($(document, '#boot').textContent || '{}');
const csrf = $(document, 'meta[name="csrf-token"]').content;
export const VERSION = boot.version;
/** Escape text for safe interpolation into HTML template strings. */
export function esc(value) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, (c) => map[c]);
}
function isSafe(v) {
    return typeof v === 'object' && v !== null && v.__raw === true;
}
/** Tagged template that escapes every interpolation unless wrapped in raw() or html``. */
export function html(strings, ...values) {
    let out = '';
    strings.forEach((s, i) => {
        out += s;
        if (i < values.length) {
            const v = values[i];
            if (isSafe(v))
                out += v.value;
            else if (Array.isArray(v))
                out += v.map((x) => (isSafe(x) ? x.value : esc(x))).join('');
            else
                out += esc(v);
        }
    });
    return { __raw: true, value: out, toString() { return out; } };
}
export const raw = (value) => {
    const v = String(value ?? '');
    return { __raw: true, value: v, toString() { return v; } };
};
export class ApiError extends Error {
    status;
    errors;
    constructor(message, status, errors = {}) {
        super(message);
        this.status = status;
        this.errors = errors || {};
    }
}
export async function api(path, { method = 'GET', body, form, query, raw: rawResponse } = {}) {
    let url = '/dashboard/api' + path;
    if (query) {
        const params = new URLSearchParams();
        Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '')
            params.set(k, String(v)); });
        const qs = params.toString();
        if (qs)
            url += '?' + qs;
    }
    const headers = { 'X-CSRF-Token': csrf, Accept: 'application/json' };
    let payload;
    if (form)
        payload = form;
    else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }
    const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
    if (rawResponse)
        return res;
    if (res.status === 401) {
        location.href = '/login';
        throw new ApiError('Please log in again', 401);
    }
    if (res.status === 204)
        return {};
    let data = {};
    try {
        data = await res.json();
    }
    catch { /* non-JSON error page */ }
    if (!res.ok)
        throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.errors);
    return data;
}
/** Upload with progress (fetch has no upload progress). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function upload(path, formData, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/dashboard/api' + path);
        xhr.setRequestHeader('X-CSRF-Token', csrf);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress)
            onProgress(e.loaded / e.total); };
        xhr.onload = () => {
            let data = {};
            try {
                data = JSON.parse(xhr.responseText);
            }
            catch { /* ignore */ }
            if (xhr.status >= 200 && xhr.status < 300)
                resolve(data);
            else
                reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status, data.errors));
        };
        xhr.onerror = () => reject(new ApiError('Network error during upload', 0));
        xhr.send(formData);
    });
}
export function can(ability) {
    return boot.abilities.includes(ability);
}
/* ---- Motion ---------------------------------------------------------- */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
/**
 * Play an element's exit animation (the CSS for `.leaving`, or the class given), then run done: remove or hide it
 * there. done runs at once when motion is reduced or the element is not on screen, and at the latest after 400 ms.
 * Removing the class before the end (the element came back) still runs done, so done must check that it still applies.
 */
export function leave(el, done, cls = 'leaving') {
    if (reducedMotion.matches || !el.isConnected || el.hidden || !el.getClientRects().length) {
        done();
        return;
    }
    let over = false;
    const onEnd = (e) => { if (e.target === el)
        finish(); };
    const finish = () => {
        if (over)
            return;
        over = true;
        el.removeEventListener('animationend', onEnd);
        el.classList.remove(cls);
        done();
    };
    el.classList.add(cls);
    el.addEventListener('animationend', onEnd);
    setTimeout(finish, 400);
}
/* ---- Toasts ---------------------------------------------------------- */
export function toast(message, type = 'ok', ms = 3500) {
    const box = $(document, '#toasts');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}
/** Show an error: toast + inline field errors (from an ApiError) when a form is given. */
export function showError(err, form) {
    const errors = err instanceof ApiError ? err.errors : {};
    if (form) {
        form.querySelectorAll('.field-error').forEach((e) => e.remove());
        form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
        Object.entries(errors).forEach(([name, msg]) => {
            if (!msg)
                return;
            const input = form.querySelector(`[name="${CSS.escape(name)}"]`);
            if (!input)
                return;
            input.setAttribute('aria-invalid', 'true');
            const p = document.createElement('p');
            p.className = 'field-error';
            p.textContent = msg;
            (input.closest('.field') || input.parentElement)?.appendChild(p);
        });
    }
    toast(err instanceof Error ? err.message : String(err), 'error', 6000);
}
export function modal({ title, body, actions = [], wide = false, onOpen }) {
    return new Promise((resolve) => {
        const dlg = document.createElement('dialog');
        dlg.className = 'modal' + (wide ? ' wide' : '');
        dlg.innerHTML = `<form method="dialog" class="modal-inner">
            <header><h2>${esc(title)}</h2><button class="icon-btn" value="__close" aria-label="Close">${icon('close')}</button></header>
            <div class="modal-body">${isSafe(body) ? body.value : (body || '')}</div>
            <footer>${actions.map((a) => `<button class="btn ${esc(a.class || '')}" value="${esc(a.value)}">${esc(a.label)}</button>`).join('')}</footer>
        </form>`;
        document.body.appendChild(dlg);
        // Removed after its closing transition (see Motion in dashboard.css).
        dlg.addEventListener('close', () => { const v = dlg.returnValue; setTimeout(() => dlg.remove(), 260); resolve(v === '__close' ? null : v || null); });
        dlg.showModal();
        if (onOpen)
            onOpen(dlg);
    });
}
export async function confirmDialog(message, { title = 'Are you sure?', confirm = 'Confirm', danger = false } = {}) {
    const v = await modal({
        title,
        body: html `<p>${message}</p>`,
        actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: confirm, value: 'ok', class: danger ? 'danger' : '' }],
    });
    return v === 'ok';
}
/* ---- Formatting --------------------------------------------------------- */
const tz = boot.site.timezone || 'UTC';
export function parseUtc(value) {
    if (!value)
        return null;
    return new Date(String(value).replace(' ', 'T') + (String(value).endsWith('Z') ? '' : 'Z'));
}
export function fmtDate(value, withTime = false) {
    const d = parseUtc(value);
    if (!d || isNaN(d.getTime()))
        return '—';
    const opts = { year: 'numeric', month: 'short', day: 'numeric', timeZone: tz };
    if (withTime)
        Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
    try {
        return d.toLocaleString(undefined, opts);
    }
    catch {
        return d.toLocaleString();
    }
}
export function timeAgo(value) {
    const d = parseUtc(value);
    if (!d)
        return '—';
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [unit, secs] of units)
        if (Math.abs(s) >= secs)
            return rtf.format(-Math.round(s / secs), unit);
    return s >= 0 ? 'just now' : 'in a moment';
}
export function num(n) { return new Intl.NumberFormat().format(Number(n) || 0); }
export function short(n) { return new Intl.NumberFormat(undefined, { notation: 'compact' }).format(Number(n) || 0); }
export function bytes(n) {
    const v = Number(n) || 0;
    if (!v)
        return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(u.length - 1, Math.floor(Math.log(v) / Math.log(1024)));
    return (v / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
}
/** A prefix for element ids that stays unique when the same view is open in several places. */
let uidCounter = 0;
export function uid(prefix = 'v') { return `${prefix}${++uidCounter}-`; }
/* ---- Event bus: an editor tells open lists that something changed ---------- */
const bus = new EventTarget();
/** Announce a change, e.g. emit('changed:pages') after saving a page. */
export function emit(type, detail) { bus.dispatchEvent(new CustomEvent(type, { detail })); }
/** Listen for emit(type); returns a function that stops listening (call it in the view's cleanup). */
export function on(type, fn) {
    const handler = (e) => fn(e.detail);
    bus.addEventListener(type, handler);
    return () => bus.removeEventListener(type, handler);
}
/** Copy text to the clipboard and say so. */
export async function copyText(text, what = 'Link') {
    try {
        await navigator.clipboard.writeText(text);
        toast(`${what} copied`);
    }
    catch {
        toast('Could not copy', 'error');
    }
}
export function debounce(fn, ms = 300) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
/** Collect a form into a plain object (checkboxes => booleans, number inputs => numbers). */
export function formData(form) {
    const out = {};
    for (const el of Array.from(form.elements)) {
        if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement))
            continue;
        if (!el.name || el.disabled)
            continue;
        if (el instanceof HTMLInputElement && el.type === 'checkbox')
            out[el.name] = el.checked;
        else if (el instanceof HTMLInputElement && el.type === 'radio') {
            if (el.checked)
                out[el.name] = el.value;
        }
        else if (el instanceof HTMLInputElement && el.type === 'number')
            out[el.name] = el.value === '' ? '' : Number(el.value);
        else
            out[el.name] = el.value;
    }
    return out;
}
/** Pagination control. onPage(n) is called when a page is chosen. */
export function pager(meta, onPage) {
    const wrap = document.createElement('div');
    wrap.className = 'pager';
    if (!meta || meta.pages <= 1)
        return wrap;
    wrap.innerHTML = `<button class="btn ghost small" data-p="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>${icon('chevron-left', 16)} Prev</button>
        <span>Page ${meta.page} of ${meta.pages} · ${num(meta.total)} total</span>
        <button class="btn ghost small" data-p="${meta.page + 1}" ${meta.page >= meta.pages ? 'disabled' : ''}>Next ${icon('chevron-right', 16)}</button>`;
    wrap.addEventListener('click', (e) => {
        const b = target(e).closest('[data-p]');
        if (b && !b.disabled)
            onPage(Number(b.dataset.p));
    });
    return wrap;
}
export function badge(text, kind = '') {
    return html `<span class="badge ${kind}">${text}</span>`;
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
        try {
            msg = (await res.json()).error || msg;
        }
        catch { /* ignore */ }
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
/**
 * Placeholder shapes shown while data loads (no "Loading…" text):
 * rows (list/table rows), cards (a grid), form (label + input pairs), page (a title and rows).
 */
export function skeleton(kind = 'rows', count = 5) {
    const n = Array.from({ length: count });
    const row = '<div class="sk-row"><span class="sk sk-thumb"></span><div class="grow"><span class="sk sk-line w60"></span>'
        + '<span class="sk sk-line w40"></span></div><span class="sk sk-pill"></span></div>';
    switch (kind) {
        case 'cards': return `<div class="sk-grid" aria-busy="true" aria-label="Loading">${n.map(() => '<span class="sk sk-card"></span>').join('')}</div>`;
        case 'form': return `<div aria-busy="true" aria-label="Loading">${n.map(() => '<span class="sk sk-label"></span><span class="sk sk-input"></span>').join('')}</div>`;
        case 'page': return `<div aria-busy="true" aria-label="Loading"><span class="sk sk-title"></span><div class="panel">${n.map(() => row).join('')}</div></div>`;
        default: return `<div aria-busy="true" aria-label="Loading">${n.map(() => row).join('')}</div>`;
    }
}
