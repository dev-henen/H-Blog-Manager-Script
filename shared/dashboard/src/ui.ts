/* Small UI toolkit for the dashboard: escaping, API client, toasts, dialogs, formatting. */
import { icon } from './icons.js';

/** A field definition (engines/php/src/Support/Fields.php), used by site types and feature collections. */
export interface SiteTypeField {
    key: string;
    label: string;
    type: 'text' | 'textarea' | 'number' | 'url' | 'date' | 'datetime' | 'select' | 'list' | 'bool' | 'media' | 'gallery' | 'relation';
    /** relation: target collection ("downloads.apps"); parent: links the item under it. */
    collection?: string;
    parent?: boolean;
    help: string;
    required: boolean;
    options?: string[];
    min?: number;
    max?: number;
    accept?: 'image' | 'video' | 'audio' | 'any';
    default?: unknown;
}

/** A collection of a feature (FeatureManager::normalize). */
export interface FeatureCollection {
    id: string;
    full_id: string;
    feature: string;
    labels: { item: string; items: string };
    description: string;
    icon: string;
    route: string | null;
    nav: string | null;
    title_from: string[];
    body: string | null;
    image: string | null;
    counter: string | null;
    order: 'newest' | 'sort' | 'title';
    per_page: number;
    parent: { key: string; collection: string } | null;
    fields: SiteTypeField[];
}

/** An enabled feature as boot.features lists it. */
export interface Feature { id: string; name: string; icon: string; kind: 'posts' | 'items'; collections: FeatureCollection[] }

/** The JSON the dashboard shell embeds in <script id="boot"> (DashboardController::shell). */
export interface Boot {
    user: { id: number; name: string; email: string; role: string; [key: string]: unknown };
    abilities: string[];
    site: { name: string; url: string; timezone: string };
    /** Enabled features; each gets a section at /dashboard/f/<id>. */
    features?: Feature[];
    version: string;
    update_available: boolean;
}

/** HTML that is already safe: produced by html`` or raw(). */
export interface SafeHtml {
    __raw: true;
    value: string;
    toString(): string;
}

/** A media library item (MediaRepository::present). */
export interface MediaItem {
    id: number;
    type: 'image' | 'video' | 'audio' | 'file';
    storage: string;
    path: string;
    url: string;
    original_name: string;
    mime: string;
    size: number;
    width: number | null;
    height: number | null;
    alt: string;
    created_at: string;
    [key: string]: unknown;
}

/** Pagination metadata returned by list endpoints. */
export interface PageMeta {
    page: number;
    pages: number;
    total: number;
    per_page?: number;
}

/** Returns false to block leaving a view; `silent` is true for beforeunload (no confirm() allowed). */
export type LeaveGuard = (silent?: boolean) => boolean;

/**
 * Where a view runs: a tab, the side drawer or a floating window (workspace.ts).
 * Views talk to their host instead of the page, so several can be open at once.
 */
export interface ViewHost {
    readonly kind: 'tab' | 'drawer' | 'window';
    /** The current dashboard URL shown in this host. */
    readonly url: string;
    /** The element holding the header buttons passed to setHeader(). */
    readonly actions: HTMLElement;
    /** Title and header buttons of this view. */
    setHeader(title: string, actionsHtml?: string): void;
    /** Show another dashboard URL in this host (asks first when the view has unsaved changes). */
    navigate(url: string, opts?: { replace?: boolean }): void;
    /** Views with unsaved changes block leaving (navigating or closing). */
    setLeaveGuard(fn: LeaveGuard | null): void;
    /** Change the URL this host shows without reloading the view (e.g. after creating what it edits). */
    replaceUrl(url: string): void;
    /** After deleting what the view showed: a tab goes to `fallback`, a drawer or window closes. */
    done(fallback: string): void;
}

/** What the workspace passes to a view module's render(). */
export interface ViewContext {
    /** The section path, e.g. "posts" or "f/downloads". */
    section?: string;
    params: string[];
    query: URLSearchParams;
    host: ViewHost;
}
/** Returned by render() to clean up when the user leaves the view. */
export type Cleanup = () => void;
/** Every module in views/ exports this. */
export type RenderView = (root: HTMLElement, ctx: ViewContext) => Promise<Cleanup | void> | Cleanup | void;

/** querySelector that throws a clear error instead of returning null. */
export function $<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
    const el = root.querySelector<T>(selector);
    if (!el) throw new Error(`Dashboard bug: element not found: ${selector}`);
    return el;
}

/** Named control of a form, typed (form.elements.namedItem). */
export function field<T extends Element = HTMLInputElement>(form: HTMLFormElement, name: string): T {
    const el = form.elements.namedItem(name);
    if (!el) throw new Error(`Dashboard bug: form field not found: ${name}`);
    return el as unknown as T;
}

/** The element an event came from, for delegated handlers. */
export function target(e: Event): Element {
    return (e.target instanceof Element ? e.target : document.body);
}

export const boot: Boot = JSON.parse($(document, '#boot').textContent || '{}');
const csrf = $<HTMLMetaElement>(document, 'meta[name="csrf-token"]').content;
export const VERSION = boot.version;

/** Escape text for safe interpolation into HTML template strings. */
export function esc(value: unknown): string {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, (c) => map[c]);
}

function isSafe(v: unknown): v is SafeHtml {
    return typeof v === 'object' && v !== null && (v as SafeHtml).__raw === true;
}

/** Tagged template that escapes every interpolation unless wrapped in raw() or html``. */
export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
    let out = '';
    strings.forEach((s, i) => {
        out += s;
        if (i < values.length) {
            const v = values[i];
            if (isSafe(v)) out += v.value;
            else if (Array.isArray(v)) out += v.map((x) => (isSafe(x) ? x.value : esc(x))).join('');
            else out += esc(v);
        }
    });
    return { __raw: true, value: out, toString() { return out; } };
}
export const raw = (value: unknown): SafeHtml => {
    const v = String(value ?? '');
    return { __raw: true, value: v, toString() { return v; } };
};

export class ApiError extends Error {
    status: number;
    errors: Record<string, string>;
    constructor(message: string, status: number, errors: Record<string, string> | null = {}) {
        super(message);
        this.status = status;
        this.errors = errors || {};
    }
}

export interface ApiOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    form?: FormData;
    query?: Record<string, string | number | boolean | null | undefined>;
}

/**
 * JSON API client for /dashboard/api. Response shapes come from the PHP
 * controllers, so they default to `any`; pass a type where it helps.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(path: string, opts?: ApiOptions & { raw?: false }): Promise<T>;
export async function api(path: string, opts: ApiOptions & { raw: true }): Promise<Response>;
export async function api(path: string, { method = 'GET', body, form, query, raw: rawResponse }: ApiOptions & { raw?: boolean } = {}): Promise<unknown> {
    let url = '/dashboard/api' + path;
    if (query) {
        const params = new URLSearchParams();
        Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') params.set(k, String(v)); });
        const qs = params.toString();
        if (qs) url += '?' + qs;
    }
    const headers: Record<string, string> = { 'X-CSRF-Token': csrf, Accept: 'application/json' };
    let payload: BodyInit | undefined;
    if (form) payload = form;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin' });
    if (rawResponse) return res;
    if (res.status === 401) { location.href = '/login'; throw new ApiError('Please log in again', 401); }
    if (res.status === 204) return {};
    let data: { error?: string; errors?: Record<string, string> } & Record<string, unknown> = {};
    try { data = await res.json(); } catch { /* non-JSON error page */ }
    if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.errors);
    return data;
}

/** Upload with progress (fetch has no upload progress). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function upload<T = any>(path: string, formData: FormData, onProgress?: (fraction: number) => void): Promise<T> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/dashboard/api' + path);
        xhr.setRequestHeader('X-CSRF-Token', csrf);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        xhr.onload = () => {
            let data: { error?: string; errors?: Record<string, string> } & Record<string, unknown> = {};
            try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
            if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
            else reject(new ApiError(data.error || `Upload failed (${xhr.status})`, xhr.status, data.errors));
        };
        xhr.onerror = () => reject(new ApiError('Network error during upload', 0));
        xhr.send(formData);
    });
}

export function can(ability: string): boolean {
    return boot.abilities.includes(ability);
}

/* ---- Motion ---------------------------------------------------------- */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Play an element's exit animation (the CSS for `.leaving`, or the class given), then run done: remove or hide it
 * there. done runs at once when motion is reduced or the element is not on screen, and at the latest after 400 ms.
 * Removing the class before the end (the element came back) still runs done, so done must check that it still applies.
 */
export function leave(el: HTMLElement, done: () => void, cls = 'leaving'): void {
    if (reducedMotion.matches || !el.isConnected || el.hidden || !el.getClientRects().length) { done(); return; }
    let over = false;
    const onEnd = (e: AnimationEvent): void => { if (e.target === el) finish(); };
    const finish = (): void => {
        if (over) return;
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
export function toast(message: string, type: 'ok' | 'error' | 'info' = 'ok', ms = 3500): void {
    const box = $(document, '#toasts');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, ms);
}

/** Show an error: toast + inline field errors (from an ApiError) when a form is given. */
export function showError(err: unknown, form?: HTMLFormElement | null): void {
    const errors = err instanceof ApiError ? err.errors : {};
    if (form) {
        form.querySelectorAll('.field-error').forEach((e) => e.remove());
        form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
        Object.entries(errors).forEach(([name, msg]) => {
            if (!msg) return;
            const input = form.querySelector(`[name="${CSS.escape(name)}"]`);
            if (!input) return;
            input.setAttribute('aria-invalid', 'true');
            const p = document.createElement('p');
            p.className = 'field-error';
            p.textContent = msg;
            (input.closest('.field') || input.parentElement)?.appendChild(p);
        });
    }
    toast(err instanceof Error ? err.message : String(err), 'error', 6000);
}

/* ---- Dialogs ---------------------------------------------------------- */
export interface ModalAction { label: string; value: string; class?: string }

export function modal({ title, body, actions = [], wide = false, onOpen }: {
    title: string;
    body?: string | SafeHtml;
    actions?: ModalAction[];
    wide?: boolean;
    onOpen?: (dlg: HTMLDialogElement) => void;
}): Promise<string | null> {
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
        if (onOpen) onOpen(dlg);
    });
}

export async function confirmDialog(message: string, { title = 'Are you sure?', confirm = 'Confirm', danger = false } = {}): Promise<boolean> {
    const v = await modal({
        title,
        body: html`<p>${message}</p>`,
        actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: confirm, value: 'ok', class: danger ? 'danger' : '' }],
    });
    return v === 'ok';
}

/* ---- Formatting --------------------------------------------------------- */
const tz = boot.site.timezone || 'UTC';
export function parseUtc(value: unknown): Date | null {
    if (!value) return null;
    return new Date(String(value).replace(' ', 'T') + (String(value).endsWith('Z') ? '' : 'Z'));
}
export function fmtDate(value: unknown, withTime = false): string {
    const d = parseUtc(value);
    if (!d || isNaN(d.getTime())) return '—';
    const opts: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: tz };
    if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
    try { return d.toLocaleString(undefined, opts); } catch { return d.toLocaleString(); }
}
export function timeAgo(value: unknown): string {
    const d = parseUtc(value);
    if (!d) return '—';
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [unit, secs] of units) if (Math.abs(s) >= secs) return rtf.format(-Math.round(s / secs), unit);
    return s >= 0 ? 'just now' : 'in a moment';
}
export function num(n: unknown): string { return new Intl.NumberFormat().format(Number(n) || 0); }
export function short(n: unknown): string { return new Intl.NumberFormat(undefined, { notation: 'compact' }).format(Number(n) || 0); }
export function bytes(n: unknown): string {
    const v = Number(n) || 0;
    if (!v) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(u.length - 1, Math.floor(Math.log(v) / Math.log(1024)));
    return (v / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
}

/** A prefix for element ids that stays unique when the same view is open in several places. */
let uidCounter = 0;
export function uid(prefix = 'v'): string { return `${prefix}${++uidCounter}-`; }

/* ---- Event bus: an editor tells open lists that something changed ---------- */
const bus = new EventTarget();
/** Announce a change, e.g. emit('changed:pages') after saving a page. */
export function emit(type: string, detail?: unknown): void { bus.dispatchEvent(new CustomEvent(type, { detail })); }
/** Listen for emit(type); returns a function that stops listening (call it in the view's cleanup). */
export function on(type: string, fn: (detail: unknown) => void): () => void {
    const handler = (e: Event): void => fn((e as CustomEvent).detail);
    bus.addEventListener(type, handler);
    return () => bus.removeEventListener(type, handler);
}

/** Copy text to the clipboard and say so. */
export async function copyText(text: string, what = 'Link'): Promise<void> {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast('Could not copy', 'error'); }
}

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms = 300): (...args: A) => void {
    let t: ReturnType<typeof setTimeout> | undefined;
    return (...args: A) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Collect a form into a plain object (checkboxes => booleans, number inputs => numbers). */
export function formData(form: HTMLFormElement): Record<string, string | number | boolean> {
    const out: Record<string, string | number | boolean> = {};
    for (const el of Array.from(form.elements)) {
        if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
        if (!el.name || el.disabled) continue;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') out[el.name] = el.checked;
        else if (el instanceof HTMLInputElement && el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
        else if (el instanceof HTMLInputElement && el.type === 'number') out[el.name] = el.value === '' ? '' : Number(el.value);
        else out[el.name] = el.value;
    }
    return out;
}

/** Pagination control. onPage(n) is called when a page is chosen. */
export function pager(meta: PageMeta | null | undefined, onPage: (page: number) => void): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'pager';
    if (!meta || meta.pages <= 1) return wrap;
    wrap.innerHTML = `<button class="btn ghost small" data-p="${meta.page - 1}" ${meta.page <= 1 ? 'disabled' : ''}>${icon('chevron-left', 16)} Prev</button>
        <span>Page ${meta.page} of ${meta.pages} · ${num(meta.total)} total</span>
        <button class="btn ghost small" data-p="${meta.page + 1}" ${meta.page >= meta.pages ? 'disabled' : ''}>Next ${icon('chevron-right', 16)}</button>`;
    wrap.addEventListener('click', (e) => {
        const b = target(e).closest<HTMLButtonElement>('[data-p]');
        if (b && !b.disabled) onPage(Number(b.dataset.p));
    });
    return wrap;
}

export function badge(text: string, kind = ''): SafeHtml {
    return html`<span class="badge ${kind}">${text}</span>`;
}

export function statusBadge(status: string): SafeHtml {
    const kinds: Record<string, string> = { published: 'green', draft: 'gray', scheduled: 'blue', active: 'green', unsubscribed: 'gray', disabled: 'red', pending: 'blue', sent: 'green', failed: 'red' };
    return badge(status, kinds[status] || '');
}

/** Download a file returned by the API (keeps CSRF/session). */
export async function download(path: string, fallbackName: string): Promise<void> {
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

/**
 * Placeholder shapes shown while data loads (no "Loading…" text):
 * rows (list/table rows), cards (a grid), form (label + input pairs), page (a title and rows).
 */
export function skeleton(kind: 'rows' | 'cards' | 'form' | 'page' = 'rows', count = 5): string {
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
