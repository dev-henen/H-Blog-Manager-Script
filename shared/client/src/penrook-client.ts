/*
 * Penrook client renderer (site.render_mode = client).
 *
 * The first page comes from the server as normal HTML (good for search engines and
 * for visitors without JavaScript). After that, same-site links and GET forms are
 * handled here: the page's template name and data are fetched as JSON (request
 * header "X-Penrook-Render: context") and rendered in the browser with Twig.js,
 * using the active theme's own Twig templates (GET /_penrook/templates).
 *
 * Anything unexpected (an error, a non-JSON answer, a redirect elsewhere) falls back
 * to a normal full page load, so the site never breaks because of this script.
 *
 * Theme scripts: external scripts run once per visit; inline scripts and scripts not
 * loaded before run after each render. Every render (including the first page)
 * dispatches "penrook:load" on document, after the page's new external scripts have
 * run: themes initialise per-page widgets there.
 */
(function () {
    // ---- Types ---------------------------------------------------------------

    interface ClientConfig {
        theme: string;
        version: string;
        templates: string;
        site_url: string;
        timezone: string;
        date_format: string;
        settings: Record<string, unknown>;
    }

    interface ContextResponse {
        template: string;
        status: number;
        theme_version?: string;
        context: Record<string, unknown>;
    }

    interface TwigTemplate {
        render(context: Record<string, unknown>): string;
    }

    interface TwigStatic {
        twig(params: Record<string, unknown>): TwigTemplate;
        extendFilter(name: string, fn: (value: unknown, params?: unknown[]) => unknown): void;
        extendFunction(name: string, fn: (...args: any[]) => unknown): void;
        cache(enabled: boolean): void;
    }

    interface Wall {
        y: number; m: number; d: number; h: number; i: number; s: number; ms: number;
        offset: number; // minutes east of UTC
        abbr: string;
        instant: number; // ms since epoch
    }

    // ---- Dates (PHP date() formats in the site's time zone) -------------------

    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
        'October', 'November', 'December'];

    function pad(n: number, len = 2): string {
        let s = String(Math.abs(Math.trunc(n)));
        while (s.length < len) s = '0' + s;
        return (n < 0 ? '-' : '') + s;
    }

    /** Wall-clock fields of an instant in a time zone. */
    function wallAt(instant: number, zone: string): Wall {
        let parts: Intl.DateTimeFormatPart[];
        try {
            parts = new Intl.DateTimeFormat('en-US', {
                timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
                hour: 'numeric', minute: 'numeric', second: 'numeric', timeZoneName: 'short',
            }).formatToParts(new Date(instant));
        } catch (e) {
            return wallAt(instant, 'UTC');
        }
        const get = (t: string) => {
            const p = parts.find((x) => x.type === t);
            return p ? p.value : '';
        };
        const w: Wall = {
            y: +get('year'), m: +get('month'), d: +get('day'), h: +get('hour') % 24, i: +get('minute'), s: +get('second'),
            ms: ((instant % 1000) + 1000) % 1000, offset: 0, abbr: get('timeZoneName'), instant,
        };
        w.offset = Math.round((Date.UTC(w.y, w.m - 1, w.d, w.h, w.i, w.s) - (instant - w.ms)) / 60000);
        if (w.offset === 0) w.abbr = zone === 'UTC' ? 'UTC' : w.abbr.replace(/^GMT$/, 'GMT');
        return w;
    }

    /** Twig's date input: now, a Unix timestamp, an ISO string, or a zone-less local date/time. */
    function toWall(value: unknown, zone: string): Wall | null {
        if (value === null || value === undefined || value === '') return wallAt(Date.now(), zone);
        if (typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value))) {
            return wallAt(Number(value) * 1000, zone);
        }
        if (value instanceof Date) return wallAt(value.getTime(), zone);
        if (typeof value !== 'string') return null;
        const str = value.trim();
        // No zone in the string: it is already site-local time (date and datetime fields).
        const local = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(str);
        if (local) {
            const f = local.map((x) => (x === undefined ? 0 : Number(x)));
            const guess = Date.UTC(f[1], f[2] - 1, f[3], f[4], f[5], f[6]);
            const off = wallAt(guess, zone).offset;
            const w = wallAt(guess - off * 60000, zone);
            return { ...w, y: f[1], m: f[2], d: f[3], h: f[4], i: f[5], s: f[6], ms: 0 };
        }
        if (str === 'now') return wallAt(Date.now(), zone);
        const t = Date.parse(str);
        return isNaN(t) ? null : wallAt(t, zone);
    }

    function isoWeek(w: Wall): { week: number; year: number } {
        const date = new Date(Date.UTC(w.y, w.m - 1, w.d));
        const dow = date.getUTCDay() || 7;
        date.setUTCDate(date.getUTCDate() + 4 - dow);
        const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
        return { week: Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7), year: date.getUTCFullYear() };
    }

    function offsetText(min: number, colon: boolean): string {
        const sign = min < 0 ? '-' : '+';
        const a = Math.abs(min);
        return sign + pad(Math.floor(a / 60)) + (colon ? ':' : '') + pad(a % 60);
    }

    /** PHP date() format characters. */
    function formatDate(w: Wall, format: string, zone: string): string {
        const dow = new Date(Date.UTC(w.y, w.m - 1, w.d)).getUTCDay();
        const leap = (w.y % 4 === 0 && w.y % 100 !== 0) || w.y % 400 === 0;
        const h12 = w.h % 12 || 12;
        const char = (c: string): string => {
            switch (c) {
                case 'd': return pad(w.d);
                case 'D': return DAYS[dow].slice(0, 3);
                case 'j': return String(w.d);
                case 'l': return DAYS[dow];
                case 'N': return String(dow || 7);
                case 'S': {
                    if (w.d >= 11 && w.d <= 13) return 'th';
                    return ['th', 'st', 'nd', 'rd'][w.d % 10] || 'th';
                }
                case 'w': return String(dow);
                case 'z': return String(Math.round((Date.UTC(w.y, w.m - 1, w.d) - Date.UTC(w.y, 0, 1)) / 86400000));
                case 'W': return pad(isoWeek(w).week);
                case 'F': return MONTHS[w.m - 1];
                case 'm': return pad(w.m);
                case 'M': return MONTHS[w.m - 1].slice(0, 3);
                case 'n': return String(w.m);
                case 't': return String(new Date(Date.UTC(w.y, w.m, 0)).getUTCDate());
                case 'L': return leap ? '1' : '0';
                case 'o': return String(isoWeek(w).year);
                case 'Y': return String(w.y);
                case 'y': return pad(w.y % 100);
                case 'a': return w.h < 12 ? 'am' : 'pm';
                case 'A': return w.h < 12 ? 'AM' : 'PM';
                case 'g': return String(h12);
                case 'G': return String(w.h);
                case 'h': return pad(h12);
                case 'H': return pad(w.h);
                case 'i': return pad(w.i);
                case 's': return pad(w.s);
                case 'u': return pad(w.ms * 1000, 6);
                case 'v': return pad(w.ms, 3);
                case 'e': return zone;
                case 'I': return '0';
                case 'O': return offsetText(w.offset, false);
                case 'P': return offsetText(w.offset, true);
                case 'p': return w.offset === 0 ? 'Z' : offsetText(w.offset, true);
                case 'T': return w.abbr;
                case 'Z': return String(w.offset * 60);
                case 'c': return formatDate(w, 'Y-m-d\\TH:i:sP', zone);
                case 'r': return formatDate(w, 'D, d M Y H:i:s O', zone);
                case 'U': return String(Math.floor(w.instant / 1000));
                default: return c;
            }
        };
        let out = '';
        for (let k = 0; k < format.length; k++) {
            const c = format.charAt(k);
            if (c === '\\' && k + 1 < format.length) {
                out += format.charAt(++k);
            } else {
                out += char(c);
            }
        }
        return out;
    }

    // ---- Penrook's Twig extensions (same as the PHP engine's View::makeEnv) ---

    function decodeEntities(text: string): string {
        if (typeof document !== 'undefined') {
            const t = document.createElement('textarea');
            t.innerHTML = text;
            return t.value;
        }
        return text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (all, e: string) => {
            const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
            const k = e.toLowerCase();
            if (named[k]) return named[k];
            const code = k.charAt(1) === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
            return isNaN(code) ? all : String.fromCodePoint(code);
        });
    }

    /** Same as Str::excerpt: plain text, cut at a word boundary, with an ellipsis. */
    function excerpt(html: unknown, length = 160): string {
        let s = String(html ?? '');
        s = s.replace(/<(br|\/p|\/h[1-6]|\/li|\/div|\/td|\/tr)[^>]*>/gi, ' ');
        s = s.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
        s = s.replace(/<[^>]*>/g, '');
        const text = decodeEntities(s).replace(/\s+/g, ' ').trim();
        const chars = Array.from(text);
        if (chars.length <= length) return text;
        let cut = chars.slice(0, length).join('');
        const space = cut.lastIndexOf(' ');
        if (space !== -1 && Array.from(cut.slice(0, space)).length > length * 0.6) cut = cut.slice(0, space);
        return cut.replace(/[ ,.;:-]+$/, '') + '…';
    }

    function shortNumber(value: unknown): string {
        let n = Math.trunc(Number(value) || 0);
        const units = ['', 'K', 'M', 'B', 'T'];
        let i = 0;
        while (Math.abs(n) >= 1000 && i < units.length - 1) {
            n /= 1000;
            i++;
        }
        return (i === 0 ? String(Math.trunc(n)) : n.toFixed(1).replace(/\.?0+$/, '')) + units[i];
    }

    function bytes(value: unknown): string {
        let n = Math.trunc(Number(value) || 0);
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let i = 0;
        while (n >= 1024 && i < units.length - 1) {
            n /= 1024;
            i++;
        }
        return String(Math.round(n * 10) / 10) + ' ' + units[i];
    }

    function setup(Twig: TwigStatic, cfg: ClientConfig): void {
        Twig.cache(true);
        const zone = cfg.timezone || 'UTC';
        Twig.extendFilter('excerpt', (v, p) => excerpt(v, p && p.length ? Number(p[0]) : 160));
        Twig.extendFilter('short_number', (v) => shortNumber(v));
        Twig.extendFilter('bytes', (v) => bytes(v));
        Twig.extendFilter('date', (v, p) => {
            const w = toWall(v, zone);
            if (!w) return String(v);
            const format = p && p.length && p[0] ? String(p[0]) : cfg.date_format || 'F j, Y H:i';
            return formatDate(w, format, zone);
        });
        Twig.extendFunction('asset', (path: string) => '/themes/' + cfg.theme + '/' + String(path || '').replace(/^\/+/, ''));
        Twig.extendFunction('url', (path = '/') => cfg.site_url + '/' + String(path).replace(/^\/+/, ''));
        Twig.extendFunction('setting', (key: string, fallback: unknown = null) =>
            Object.prototype.hasOwnProperty.call(cfg.settings, key) ? cfg.settings[key] : fallback);
        Twig.extendFunction('csrf_token', () => {
            if (typeof document === 'undefined') return '';
            const meta = document.querySelector('meta[name="csrf-token"]');
            return meta ? meta.getAttribute('content') || '' : '';
        });
    }

    const registered = new Set<string>();

    /**
     * Render a template by name. Every template is registered once under its name
     * (e.g. "partials/post-card.twig"), which is how Twig.js resolves include/extends.
     */
    function render(Twig: TwigStatic, templates: Record<string, string>, name: string, context: Record<string, unknown>): string {
        for (const n of Object.keys(templates)) {
            if (registered.has(n)) continue;
            registered.add(n);
            Twig.twig({ id: n, data: templates[n], allowInlineIncludes: true, autoescape: true, rethrow: true });
        }
        if (!registered.has(name)) throw new Error('Unknown template ' + name);
        return Twig.twig({ ref: name }).render(context);
    }

    const api = { setup, render, excerpt, shortNumber, bytes, formatDate, toWall };
    (globalThis as any).PenrookClient = api;

    // ---- Router (browsers only) ----------------------------------------------

    if (typeof document === 'undefined' || typeof history === 'undefined' || !('fetch' in globalThis)) return;
    const Twig = (globalThis as any).Twig as TwigStatic | undefined;
    const cfgEl = document.getElementById('penrook-client');
    if (!Twig || !cfgEl) return;
    let cfg: ClientConfig;
    try {
        cfg = JSON.parse(cfgEl.textContent || '{}') as ClientConfig;
    } catch (e) {
        return;
    }
    setup(Twig, cfg);

    /** Paths that are not theme pages, or must always load in full. */
    const SKIP = /^\/(dashboard|login|logout|reset-password|api|uploads|themes|images|_penrook|preview|subscribe|cron|feed|rss\.xml|sitemap|robots\.txt)(\/|$|\.)/;

    let templates: Promise<Record<string, string>> | null = null;
    let current = 0; // id of the latest navigation; older ones are dropped
    const loadedScripts = new Set<string>();
    document.querySelectorAll<HTMLScriptElement>('script[src]').forEach((s) => loadedScripts.add(s.src));

    function loadTemplates(): Promise<Record<string, string>> {
        if (!templates) {
            templates = fetch(cfg.templates, { credentials: 'same-origin' })
                .then((res) => {
                    if (!res.ok) throw new Error('templates ' + res.status);
                    return res.json() as Promise<{ templates: Record<string, string> }>;
                })
                .then((data) => data.templates);
            templates.catch(() => { templates = null; });
        }
        return templates;
    }

    function handles(url: URL): boolean {
        if (url.origin !== location.origin) return false;
        if (SKIP.test(url.pathname)) return false;
        if (/\.[a-z0-9]{1,5}$/i.test(url.pathname)) return false; // files
        return true;
    }

    function saveScroll(): void {
        const state = Object.assign({}, history.state || {}, { penrook: true, x: scrollX, y: scrollY });
        try { history.replaceState(state, ''); } catch (e) { /* ignore */ }
    }

    function syncHead(doc: Document): void {
        document.title = doc.title;
        const selector = 'meta[name]:not([name="viewport"]):not([name="csrf-token"]), meta[property], link[rel="canonical"], '
            + 'link[rel="alternate"], link[rel="prev"], link[rel="next"], script[type="application/ld+json"]';
        document.head.querySelectorAll(selector).forEach((el) => el.remove());
        doc.head.querySelectorAll(selector).forEach((el) => document.head.appendChild(document.importNode(el, true)));
        // Stylesheets the new page needs that this one does not have yet.
        const have = new Set(Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map((l) => l.href));
        doc.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]').forEach((l) => {
            const abs = new URL(l.getAttribute('href') || '', location.href).href;
            if (!have.has(abs)) document.head.appendChild(document.importNode(l, true));
        });
        const lang = doc.documentElement.getAttribute('lang');
        if (lang) document.documentElement.setAttribute('lang', lang);
    }

    /**
     * Scripts parsed from a string never run: recreate the ones that should.
     * Resolves once the new external scripts have loaded (or failed, or 5 s passed).
     */
    function runScripts(root: HTMLElement): Promise<void> {
        const pending: Promise<void>[] = [];
        root.querySelectorAll('script').forEach((old) => {
            const type = (old.getAttribute('type') || '').toLowerCase();
            if (type && !/^(text|application)\/(javascript|ecmascript)$|^module$/.test(type)) return; // data blocks
            const src = old.getAttribute('src');
            if (src) {
                const abs = new URL(src, location.href).href;
                if (loadedScripts.has(abs)) return;
                loadedScripts.add(abs);
            }
            const s = document.createElement('script');
            for (const a of Array.from(old.attributes)) s.setAttribute(a.name, a.value);
            if (src) {
                s.async = false; // keep document order among external scripts
                pending.push(new Promise((done) => {
                    s.addEventListener('load', () => done());
                    s.addEventListener('error', () => done());
                }));
            } else {
                s.textContent = old.textContent;
            }
            old.replaceWith(s);
        });
        if (!pending.length) return Promise.resolve();
        return Promise.race([
            Promise.all(pending).then(() => undefined),
            new Promise<void>((done) => setTimeout(done, 5000)),
        ]);
    }

    function swapBody(doc: Document): Promise<void> {
        const body = document.body;
        for (const a of Array.from(body.attributes)) body.removeAttribute(a.name);
        for (const a of Array.from(doc.body.attributes)) body.setAttribute(a.name, a.value);
        body.replaceChildren(...Array.from(doc.body.childNodes).map((n) => document.importNode(n, true)));
        return runScripts(body);
    }

    function focusMain(): void {
        const main = document.querySelector<HTMLElement>('main, [role="main"]');
        if (!main) return;
        if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        main.focus({ preventScroll: true });
    }

    function busy(on: boolean): void {
        document.documentElement.classList.toggle('penrook-navigating', on);
        if (on) document.documentElement.setAttribute('aria-busy', 'true');
        else document.documentElement.removeAttribute('aria-busy');
    }

    async function navigate(target: string, mode: 'push' | 'pop' | 'replace', scroll?: { x: number; y: number }): Promise<void> {
        const id = ++current;
        const url = new URL(target, location.href);
        if (mode !== 'pop') saveScroll();
        busy(true);
        try {
            const [res, tpl] = await Promise.all([
                fetch(url.href, {
                    credentials: 'same-origin',
                    headers: { 'X-Penrook-Render': 'context', Accept: 'application/json' },
                }),
                loadTemplates(),
            ]);
            if (id !== current) return;
            const final = new URL(res.url || url.href);
            final.hash = url.hash;
            if (!(res.headers.get('Content-Type') || '').includes('application/json') || !handles(final)) {
                throw new Error('not a theme page');
            }
            const data = (await res.json()) as ContextResponse;
            if (id !== current) return;
            // The theme or its templates changed since this page loaded: start fresh.
            if (data.theme_version && data.theme_version !== cfg.version) throw new Error('theme changed');
            const html = render(Twig!, tpl, data.template, data.context);
            const doc = new DOMParser().parseFromString(html, 'text/html');
            if (mode === 'push') history.pushState({ penrook: true, x: 0, y: 0 }, '', final.href);
            else if (mode === 'replace') history.replaceState({ penrook: true, x: 0, y: 0 }, '', final.href);
            syncHead(doc);
            const scriptsDone = swapBody(doc);
            if (scroll) {
                scrollTo(scroll.x, scroll.y);
            } else if (final.hash.length > 1) {
                const el = document.getElementById(decodeURIComponent(final.hash.slice(1)));
                if (el) el.scrollIntoView(); else scrollTo(0, 0);
            } else {
                scrollTo(0, 0);
            }
            focusMain();
            await scriptsDone;
            if (id !== current) return;
            document.dispatchEvent(new CustomEvent('penrook:load', { detail: { url: final.href, template: data.template } }));
        } catch (err) {
            if (id !== current) return;
            // Anything unexpected: let the browser load the page the normal way.
            if (err instanceof Error && err.message !== 'not a theme page') {
                console.warn('Penrook client rendering fell back to a full page load: ' + err.message, err);
            }
            if (mode === 'pop') location.reload(); else location.assign(url.href);
        } finally {
            if (id === current) busy(false);
        }
    }

    document.addEventListener('click', (e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (!a || a.hasAttribute('download') || a.hasAttribute('data-no-client') || (a.target && a.target !== '_self')) return;
        if (a.getAttribute('rel')?.includes('external')) return;
        const url = new URL(a.href, location.href);
        if (!handles(url)) return;
        // Same page, different anchor: leave it to the browser.
        if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
        e.preventDefault();
        navigate(url.href, 'push');
    });

    document.addEventListener('submit', (e) => {
        const form = e.target as HTMLFormElement;
        if (e.defaultPrevented || !(form instanceof HTMLFormElement)) return;
        if ((form.getAttribute('method') || 'get').toLowerCase() !== 'get' || form.hasAttribute('data-no-client')) return;
        if (form.target && form.target !== '_self') return;
        const url = new URL(form.getAttribute('action') || location.href, location.href);
        if (!handles(url)) return;
        const params = new URLSearchParams();
        new FormData(form, (e as SubmitEvent).submitter || undefined).forEach((v, k) => {
            if (typeof v === 'string') params.append(k, v);
        });
        url.search = params.toString();
        url.hash = '';
        e.preventDefault();
        navigate(url.href, 'push');
    });

    window.addEventListener('popstate', (e) => {
        const state = e.state as { penrook?: boolean; x?: number; y?: number } | null;
        if (!state || !state.penrook) return; // an anchor jump or someone else's entry
        navigate(location.href, 'pop', { x: state.x || 0, y: state.y || 0 });
    });

    let scrollTimer = 0;
    window.addEventListener('scroll', () => {
        clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(saveScroll, 150);
    }, { passive: true });

    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    saveScroll();
    // Prefetch templates when the browser is idle, so the first click is quick.
    const idle = (globalThis as any).requestIdleCallback || ((fn: () => void) => setTimeout(fn, 1500));
    idle(() => { loadTemplates().catch(() => {}); });

    const first = () => document.dispatchEvent(new CustomEvent('penrook:load', { detail: { url: location.href, initial: true } }));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first); else first();
})();
