// Client rendering mode in a real browser: navigation without reloads, back/forward,
// GET search forms, feed infinite scroll, paths that must load in full, and no
// console or page errors. Runs on each bundled theme as an anonymous visitor.
//
//   node tests/client-nav-test.ts      (Node 22.18+ runs TypeScript directly)
//
// Env: B (base URL), EMAIL, PW (to switch theme/mode; both restored at the end),
//      THEMES (comma list), PUPPETEER (puppeteer-core folder), CHROME (browser executable).
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE = process.env.B || 'http://127.0.0.1:8000';
const EMAIL = process.env.EMAIL || 'admin@webmaster.com';
const PW = process.env.PW || 'Penrook2026!';
const THEMES = (process.env.THEMES || 'default,metro,lumen,journal').split(',');
const puppeteerPath = process.env.PUPPETEER || join(process.env.TEMP || '', 'penrook_icons', 'node_modules', 'puppeteer-core');
const puppeteer: any = (await import(pathToFileURL(join(puppeteerPath, 'lib', 'esm', 'puppeteer', 'puppeteer-core.js')).href)).default;

// ---- Admin session over plain HTTP (theme + render mode) -------------------
const jar = new Map<string, string>();
async function http(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    headers.set('Origin', BASE);
    const res = await fetch(BASE + path, { ...init, headers, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    return res;
}
let csrf = '';
async function api(method: string, path: string, body?: unknown): Promise<any> {
    const res = await http('/dashboard/api' + path, {
        method,
        headers: { 'X-CSRF-Token': csrf, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json();
}
await http('/login');
const login = await http('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: EMAIL, password: PW, login: '1' }),
});
if (login.status !== 302) throw new Error('login failed: ' + login.status);
csrf = /name="csrf-token" content="([^"]*)"/.exec(await (await http('/dashboard')).text())?.[1] || '';
const originalMode = (await api('GET', '/settings')).settings['site.render_mode'];
const themeList = await api('GET', '/themes');
const originalTheme = ((themeList.themes || themeList.items || []) as { slug: string; active: boolean }[]).find((t) => t.active)?.slug;
if (!originalTheme) throw new Error('could not tell the active theme');

// ---- Checks ----------------------------------------------------------------
let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
    if (ok) { pass++; console.log(`  ok   ${name}`); }
    else { fail++; console.log(`  FAIL ${name}${detail ? ': ' + detail : ''}`); }
}

const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
});

// Two designed pages: one inside the theme (rendered in the browser) and one full canvas (loads in full).
const stamp = Date.now().toString(36);
const designed = (bg: string, text: string) => ({ version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
    { id: 'cnframe', type: 'frame', style: { bg, padding: [24, 24, 24, 24] }, children: [{ id: 'cntext', type: 'text', text, style: {} }] },
] } });
const made: number[] = [];
async function makePage(title: string, layout: string, bg: string, text: string): Promise<string> {
    const r = await api('POST', '/pages', { title, slug: 'cn-' + layout + '-' + stamp, status: 'published', show_in_menu: false, layout, design: designed(bg, text) });
    made.push(r.page.id);
    return '/p/' + r.page.slug;
}

try {
    await api('PUT', '/settings', { 'site.render_mode': 'client' });
    const themePage = await makePage('Client design ' + stamp, 'theme', '#123456', 'Designed inside the theme');
    const canvasPage = await makePage('Canvas design ' + stamp, 'canvas', '#654321', 'Designed full canvas');
    for (const theme of THEMES) {
        await api('POST', `/themes/${theme}/activate`);
        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 900 });
        const errors: string[] = [];
        // Chrome logs every 4xx as an anonymous console error: track responses by URL instead.
        page.on('console', (m: any) => {
            if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push('console: ' + m.text());
        });
        page.on('pageerror', (e: Error) => errors.push('page: ' + e.message));
        page.on('response', (r: any) => {
            if (r.status() >= 400 && !r.url().includes('/no-such-page-xyz')) errors.push(`HTTP ${r.status()}: ${r.url()}`);
        });
        page.on('requestfailed', (r: any) => {
            const why = r.failure()?.errorText || '';
            if (why !== 'net::ERR_ABORTED') errors.push('request: ' + r.url() + ' ' + why);
        });

        // Every client render dispatches penrook:load; count them in the page.
        await page.evaluateOnNewDocument(() => {
            (window as any).__loads = 0;
            document.addEventListener('penrook:load', () => { (window as any).__loads++; });
        });

        await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
        check(`${theme}: client script running`, await page.evaluate(() => !!(window as any).PenrookClient && (window as any).__loads === 1));
        await page.evaluate(() => { (window as any).__marker = 'kept'; });

        // Click a link the way a visitor would, wait for the render.
        async function click(selector: string): Promise<boolean> {
            const before = await page.evaluate(() => (window as any).__loads);
            const ok = await page.evaluate((sel: string) => {
                const a = document.querySelector(sel) as HTMLElement | null;
                if (!a) return false;
                a.click();
                return true;
            }, selector);
            if (!ok) return false;
            await page.waitForFunction((n: number) => (window as any).__loads > n || !(window as any).__marker, { timeout: 10000 }, before);
            return true;
        }
        async function go(href: string): Promise<void> {
            const before = await page.evaluate(() => (window as any).__loads);
            await page.evaluate((h: string) => {
                const a = document.createElement('a');
                a.href = h;
                a.textContent = 'x';
                document.body.appendChild(a);
                a.click();
            }, href);
            await page.waitForFunction((n: number) => (window as any).__loads > n || !(window as any).__marker, { timeout: 10000 }, before);
        }
        const kept = () => page.evaluate(() => (window as any).__marker === 'kept');

        const homeTitle = await page.title();
        const clicked = await click('a[href^="/read/"]');
        check(`${theme}: post link rendered in the browser`, clicked && (await kept()) && page.url().includes('/read/')
            && (await page.title()) !== homeTitle, page.url());
        const postTitle = await page.title();
        const canonical = await page.evaluate(() => document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '');
        check(`${theme}: head updated (title, canonical)`, postTitle !== homeTitle && (canonical === '' || canonical.includes('/read/')), canonical);

        await page.goBack();
        await page.waitForFunction(() => location.pathname === '/' && document.title !== '', { timeout: 10000 });
        await page.waitForFunction((t: string) => document.title === t, { timeout: 10000 }, homeTitle);
        check(`${theme}: back button`, await kept(), page.url());
        await page.goForward();
        await page.waitForFunction((t: string) => document.title === t, { timeout: 10000 }, postTitle);
        check(`${theme}: forward button`, await kept());

        // GET search form.
        const before = await page.evaluate(() => (window as any).__loads);
        const searched = await page.evaluate(() => {
            const input = document.querySelector('form input[name="q"]') as HTMLInputElement | null;
            if (!input || !input.form) return false;
            input.value = 'chocolate';
            input.form.requestSubmit();
            return true;
        });
        if (searched) {
            await page.waitForFunction((n: number) => (window as any).__loads > n || !(window as any).__marker, { timeout: 10000 }, before);
            check(`${theme}: search form`, (await kept()) && page.url().includes('/search?q=chocolate'), page.url());
        } else {
            check(`${theme}: search form present`, false, 'no input[name=q]');
        }

        // Feed page: infinite scroll starts on a client-rendered page too.
        await go('/view-more-posts');
        const feed = await page.evaluate(() => {
            const root = document.getElementById('view-more-posts-root');
            return root ? root.getAttribute('data-load-more') : 'none';
        });
        check(`${theme}: feed load-more started`, (await kept()) && (feed === '1' || feed === 'none'), String(feed));

        await go('/no-such-page-xyz');
        check(`${theme}: 404 page rendered`, (await kept()) && (await page.evaluate(() => document.body.innerHTML.length > 100)));

        // A designed page inside the theme renders in the browser like on the server: its styles apply and
        // the theme leaves out the page title.
        await go(themePage);
        const dz = await page.evaluate((t: string) => {
            const el = document.querySelector('.pd-cnframe') as HTMLElement | null;
            return { bg: el ? getComputedStyle(el).backgroundColor : '', text: el?.textContent?.trim() || '', title: document.body.innerText.includes(t) };
        }, 'Client design ' + stamp);
        check(`${theme}: designed page rendered in the browser`, (await kept()) && dz.text === 'Designed inside the theme' && dz.bg === 'rgb(18, 52, 86)', JSON.stringify(dz));
        check(`${theme}: designed page shows no theme title`, !dz.title);
        // A full-canvas page loads in full, without the theme.
        await page.evaluate((h: string) => {
            const a = document.createElement('a');
            a.href = h;
            document.body.appendChild(a);
            a.click();
        }, canvasPage);
        // The client asks first, then hands over to a normal page load: wait until that page is showing.
        for (let i = 0; i < 100; i++) {
            const done = await page.evaluate((p: string) => location.pathname === p && document.readyState === 'complete' && (window as any).__marker !== 'kept', canvasPage).catch(() => false);
            if (done) break;
            await new Promise((r) => setTimeout(r, 100));
        }
        const cv = await page.evaluate(() => {
            const el = document.querySelector('.pd-cnframe') as HTMLElement | null;
            return { bg: el ? getComputedStyle(el).backgroundColor : '', direct: document.body.firstElementChild?.matches('style, .pd-root') ?? false };
        });
        check(`${theme}: full-canvas page loads in full`, !(await kept()) && cv.bg === 'rgb(101, 67, 33)', JSON.stringify(cv));
        await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
        await page.evaluate(() => { (window as any).__marker = 'kept'; });

        // Paths that are not theme pages load in full.
        const nav = page.waitForNavigation({ waitUntil: 'domcontentloaded' });
        await page.evaluate(() => {
            const a = document.createElement('a');
            a.href = '/login';
            document.body.appendChild(a);
            a.click();
        });
        await nav;
        check(`${theme}: /login loads in full`, !(await kept()) && page.url().endsWith('/login'));

        check(`${theme}: no console or page errors`, errors.length === 0, errors.join(' | '));
        await page.close();
    }
} finally {
    await browser.close();
    await api('POST', `/themes/${originalTheme}/activate`);
    await api('PUT', '/settings', { 'site.render_mode': originalMode });
    for (const id of made) await api('DELETE', '/pages/' + id).catch(() => {});
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
