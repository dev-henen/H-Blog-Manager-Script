// Drives the real dashboard in headless Chrome: logs in, visits every section,
// records console/page errors and failed requests, and saves screenshots.
//
//   node tests/ui-test.ts            (Node 22.18+ runs TypeScript directly)
//
// Env: B (base URL), OUT (screenshot folder), EMAIL, PW, SCHEME=light|dark,
//      PAGES (comma list), PUBLIC=0 (skip public pages),
//      PUPPETEER (path to a puppeteer-core install; default %TEMP%/penrook_icons/node_modules/puppeteer-core),
//      CHROME (browser executable).
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface Page {
    setViewport(v: { width: number; height: number }): Promise<void>;
    emulateMediaFeatures(f: { name: string; value: string }[]): Promise<void>;
    on(event: string, cb: (arg: any) => void): void;
    goto(url: string, opts?: object): Promise<unknown>;
    type(selector: string, text: string): Promise<void>;
    focus(selector: string): Promise<void>;
    keyboard: { press(key: string): Promise<void> };
    waitForNavigation(opts?: object): Promise<unknown>;
    $eval(selector: string, fn: (el: Element) => unknown): Promise<unknown>;
    $(selector: string): Promise<unknown>;
    evaluate(fn: (el: any) => unknown, arg: unknown): Promise<unknown>;
    screenshot(opts: { path: string }): Promise<unknown>;
    url(): string;
    close(): Promise<void>;
}
interface Browser { newPage(): Promise<Page>; close(): Promise<void> }

const here = dirname(fileURLToPath(import.meta.url));
const puppeteerPath = process.env.PUPPETEER || join(process.env.TEMP || '', 'penrook_icons', 'node_modules', 'puppeteer-core');
const puppeteer: { launch(opts: object): Promise<Browser> } = (await import(pathToFileURL(join(puppeteerPath, 'lib', 'esm', 'puppeteer', 'puppeteer-core.js')).href)).default;

const BASE = process.env.B || 'http://127.0.0.1:8000';
const OUT = process.env.OUT || join(here, 'shots');
const PAGES = (process.env.PAGES || [
    'dashboard', 'dashboard/posts', 'dashboard/posts/new', 'dashboard/pages', 'dashboard/media', 'dashboard/subscribers',
    'dashboard/appearance', 'dashboard/users', 'dashboard/settings', 'dashboard/settings/email', 'dashboard/settings/storage',
    'dashboard/system', 'dashboard/system/health', 'dashboard/system/cache', 'dashboard/system/tools', 'dashboard/account',
].join(',')).split(',');
const SCHEME = process.env.SCHEME || 'light';

mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--no-sandbox'],
});
const problems: string[] = [];
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 860 });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: SCHEME }]);
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${page.url()} :: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`[pageerror] ${page.url()} :: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) problems.push(`[http ${r.status()}] ${r.url()}`); });

    await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    await page.type('form[action="/login"] input[name=email]', process.env.EMAIL || 'admin@webmaster.com');
    await page.type('form[action="/login"] input[name=password]', process.env.PW || 'Penrook2026!');
    // Submit with Enter: themes differ in their button markup.
    await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle0' }),
        page.focus('form[action="/login"] input[name=password]').then(() => page.keyboard.press('Enter')),
    ]);

    for (const p of PAGES) {
        await page.goto(`${BASE}/${p}`, { waitUntil: 'networkidle0' });
        await new Promise((r) => setTimeout(r, 700));
        const title = await page.$eval('.tab-panels > .host:not([hidden]) .host-title', (el) => el.textContent).catch(() => '(no title)');
        const errorBox = await page.$('.empty.error');
        if (errorBox) problems.push(`[view error] ${p} :: ${await page.evaluate((el) => el.textContent, errorBox)}`);
        await page.screenshot({ path: join(OUT, `${SCHEME}-${p.replace(/[^a-z0-9-]+/gi, '_')}.png`) });
        console.log(`ok  ${p.padEnd(28)} title="${title}"`);
    }
    if (process.env.PUBLIC !== '0') {
        for (const p of ['', 'login']) {
            const pg = await browser.newPage();
            await pg.setViewport({ width: 1366, height: 860 });
            await pg.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: SCHEME }]);
            await pg.goto(`${BASE}/${p}`, { waitUntil: 'networkidle0' });
            await pg.screenshot({ path: join(OUT, `${SCHEME}-site_${p || 'home'}.png`) });
            await pg.close();
        }
    }
} finally {
    await browser.close();
}
console.log(problems.length ? `\n${problems.length} problem(s):\n` + problems.join('\n') : '\nno problems');
if (problems.length) process.exitCode = 1;
