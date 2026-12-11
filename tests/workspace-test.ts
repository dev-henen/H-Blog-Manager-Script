// Drives the dashboard workspace in headless Chrome: editing in tabs, right-click menus,
// windows, tabs, the command palette and the resizable sidebar. Fails on console/page errors.
//
//   node tests/workspace-test.ts     (Node 22.18+ runs TypeScript directly)
//
// Env: B (base URL), OUT (screenshot folder), EMAIL, PW, PUPPETEER, CHROME (see ui-test.ts).
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const puppeteerPath = process.env.PUPPETEER || join(process.env.TEMP || '', 'penrook_icons', 'node_modules', 'puppeteer-core');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const puppeteer: any = (await import(pathToFileURL(join(puppeteerPath, 'lib', 'esm', 'puppeteer', 'puppeteer-core.js')).href)).default;

const BASE = process.env.B || 'http://127.0.0.1:8000';
const OUT = process.env.OUT || join(here, 'shots');
mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const problems: string[] = [];
function check(name: string, ok: boolean, detail = ''): void {
    if (ok) pass++; else fail++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(48)} ${ok ? '' : detail}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--no-sandbox'],
});
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    page.on('console', (m: any) => { if (m.type() === 'error') problems.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e: any) => problems.push(`[pageerror] ${e.message}`));
    page.on('dialog', (d: any) => d.accept());

    await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    await page.type('form[action="/login"] input[name=email]', process.env.EMAIL || 'admin@webmaster.com');
    await page.type('form[action="/login"] input[name=password]', process.env.PW || 'Penrook2026!');
    await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle0' }),
        page.focus('form[action="/login"] input[name=password]').then(() => page.keyboard.press('Enter')),
    ]);
    // Start from a clean workspace.
    await page.evaluate(() => { localStorage.removeItem('penrook-workspace'); localStorage.removeItem('penrook-sidebar-collapsed'); });
    await page.goto(BASE + '/dashboard/posts', { waitUntil: 'networkidle0' });
    await page.waitForSelector('tr[data-id] .title-cell');

    const activeTitle = () => page.$eval('.tab-panels > .host:not([hidden]) .host-title', (el: Element) => el.textContent);
    const tabCount = () => page.$$eval('.tab', (els: Element[]) => els.length);

    // ---- Edit opens in its own tab --------------------------------------------
    const editTabsBefore = await tabCount();
    await page.click('tr[data-id] .actions .btn');
    await page.waitForSelector('.tab-panels > .host:not([hidden]) .title-input');
    await sleep(400);
    check('edit opens a new tab', (await tabCount()) === editTabsBefore + 1, `${editTabsBefore} -> ${await tabCount()}`);
    check('address bar shows the post', /^\/dashboard\/posts\/\d+$/.test(new URL(page.url()).pathname), page.url());
    const editTitle = await activeTitle();
    check('editor tab shows the post title', !!editTitle && editTitle !== 'Edit page', String(editTitle));
    check('no side panel any more', (await page.$('#drawer, .drawer')) === null);
    await page.screenshot({ path: join(OUT, 'ws-edit-tab.png') });

    // Save from the editor tab.
    await page.click('.tab-panels > .host:not([hidden]) button[type=submit]');
    await sleep(700);
    const toast = await page.$eval('#toasts', (el: Element) => el.textContent || '');
    check('save in the editor tab', /saved|updated|published/i.test(toast), toast);

    // Back to the list; editing the same post again switches to its tab instead of opening another.
    await page.click('.tab:first-child');
    await page.waitForSelector('.tab-panels > .host:not([hidden]) tr[data-id] .title-cell');
    await page.click('tr[data-id] .actions .btn');
    await sleep(400);
    check('same post reuses its tab', (await tabCount()) === editTabsBefore + 1, String(await tabCount()));
    check('and shows it', /^\/dashboard\/posts\/\d+$/.test(new URL(page.url()).pathname), page.url());
    await page.click('.tab.active .tab-close');
    await sleep(400);
    await page.click('.tab:first-child');
    await page.waitForSelector('.tab-panels > .host:not([hidden]) tr[data-id] .title-cell');
    // ---- Right-click menu on a row ------------------------------------------
    const row = await page.$('tr[data-id] .title-cell small');
    const box = await row.boundingBox();
    await page.mouse.click(box.x + 10, box.y + 5, { button: 'right' });
    await page.waitForSelector('.ctx-menu');
    const labels: string[] = await page.$$eval('.ctx-menu .ctx-label', (els: Element[]) => els.map((e) => e.textContent || ''));
    check('row menu has post actions', ['Edit', 'Edit in window', 'Copy link', 'Delete post'].every((l) => labels.includes(l)), labels.join(', '));
    check('row menu ends with general items', labels.includes('Reload'), labels.join(', '));
    await page.screenshot({ path: join(OUT, 'ws-context-menu.png') });

    // "Edit in window" opens a floating window.
    const items = await page.$$('.ctx-menu .ctx-item');
    for (const it of items) { if ((await it.evaluate((e: Element) => e.textContent)).includes('Edit in window')) { await it.click(); break; } }
    await page.waitForSelector('.win .host .title-input');
    await sleep(400);
    check('window opened', (await page.$$('.win')).length === 1);
    check('window bar shows it', await page.$eval('#winbar', (el: Element) => !(el as HTMLElement).hidden));

    // Drag the window by its title bar.
    const wb = await page.$eval('.win', (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y }; });
    const th = await page.$eval('.win .host-title', (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; });
    await page.mouse.move(th.x, th.y); await page.mouse.down(); await page.mouse.move(th.x + 80, th.y + 40, { steps: 6 }); await page.mouse.up();
    const wa = await page.$eval('.win', (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y }; });
    check('window moves by its title bar', Math.abs(wa.x - wb.x - 80) < 4 && Math.abs(wa.y - wb.y - 40) < 4, JSON.stringify({ wb, wa }));
    // Resize from the bottom-right corner.
    const sw = await page.$eval('.win', (el: Element) => el.getBoundingClientRect().width);
    const se = await page.$eval('.win .rz-se', (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x + 4, y: r.y + 4 }; });
    await page.mouse.move(se.x, se.y); await page.mouse.down(); await page.mouse.move(se.x + 60, se.y + 30, { steps: 5 }); await page.mouse.up();
    const sw2 = await page.$eval('.win', (el: Element) => el.getBoundingClientRect().width);
    check('window resizes from a corner', Math.abs(sw2 - sw - 60) < 4, `${sw} -> ${sw2}`);
    await page.screenshot({ path: join(OUT, 'ws-window.png') });

    // Minimise and restore from the window bar.
    await page.click('.win [data-win="min"]');
    await sleep(400); // it shrinks into its chip first
    check('minimise hides the window', await page.$eval('.win', (el: Element) => (el as HTMLElement).hidden));
    await page.click('.win-chip');
    await sleep(400); // it grows back out of its chip
    check('window bar restores it', await page.$eval('.win', (el: Element) => !(el as HTMLElement).hidden));
    // Move it to a tab.
    const tabsBefore = await tabCount();
    await page.click('.win [data-win="tab"]');
    await sleep(300);
    check('window becomes a tab', (await tabCount()) === tabsBefore + 1 && (await page.$$('.win')).length === 0);
    check('the moved view keeps its content', !!(await page.$('.tab-panels > .host:not([hidden]) .title-input')));

    // ---- Tabs ---------------------------------------------------------------
    await page.click('.tab.active .tab-close');
    await sleep(200);
    check('closing a tab', (await tabCount()) === tabsBefore);
    // Ctrl+click a sidebar link opens a background tab.
    await page.keyboard.down('Control');
    await page.click('.nav a[data-section="media"]');
    await page.keyboard.up('Control');
    await sleep(300);
    check('Ctrl+click opens a background tab', (await tabCount()) === tabsBefore + 1 && (await activeTitle()) === 'Writing', String(await activeTitle()));
    // Tab menu: "Close other tabs".
    const tabBox = await (await page.$('.tab.active')).boundingBox();
    await page.mouse.click(tabBox.x + 30, tabBox.y + 10, { button: 'right' });
    await page.waitForSelector('.ctx-menu');
    const tabLabels: string[] = await page.$$eval('.ctx-menu .ctx-label', (els: Element[]) => els.map((e) => e.textContent || ''));
    check('tab menu', ['Reload', 'Duplicate', 'Move to window', 'Close other tabs'].every((l) => tabLabels.includes(l)), tabLabels.join(', '));
    await page.keyboard.press('Escape');

    // ---- Command palette ------------------------------------------------------
    await page.keyboard.down('Control'); await page.keyboard.press('k'); await page.keyboard.up('Control');
    await page.waitForSelector('dialog.palette[open] input');
    await page.type('dialog.palette input', 'settings');
    await sleep(150);
    await page.screenshot({ path: join(OUT, 'ws-palette.png') });
    await page.keyboard.press('Enter');
    await sleep(800);
    check('palette opens Settings', (await activeTitle()) === 'Settings', String(await activeTitle()));

    // ---- Sidebar ----------------------------------------------------------------
    const sbw = await page.$eval('#sidebar', (el: Element) => el.getBoundingClientRect().width);
    const sh = await page.$eval('#sidebar-handle', (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 300 }; });
    await page.mouse.move(sh.x, sh.y); await page.mouse.down(); await page.mouse.move(sh.x + 60, sh.y, { steps: 5 }); await page.mouse.up();
    const sbw2 = await page.$eval('#sidebar', (el: Element) => el.getBoundingClientRect().width);
    check('sidebar resizes', Math.abs(sbw2 - sbw - 60) < 6, `${sbw} -> ${sbw2}`);
    await page.click('#collapse-btn');
    await sleep(400); // the sidebar glides closed
    const collapsed = await page.$eval('#sidebar', (el: Element) => el.getBoundingClientRect().width);
    check('sidebar collapses to icons', collapsed === 64, String(collapsed));
    await page.screenshot({ path: join(OUT, 'ws-collapsed.png') });
    await page.click('#collapse-btn');

    // ---- Other lists have menus too ---------------------------------------------
    await page.click('.nav a[data-section="media"]');
    await page.waitForSelector('.tab-panels > .host:not([hidden]) .media-tile');
    const tile = await (await page.$('.tab-panels > .host:not([hidden]) .media-tile')).boundingBox();
    await page.mouse.click(tile.x + 20, tile.y + 20, { button: 'right' });
    await page.waitForSelector('.ctx-menu');
    const mediaLabels: string[] = await page.$$eval('.ctx-menu .ctx-label', (els: Element[]) => els.map((e) => e.textContent || ''));
    check('media menu', ['Details and alt text', 'Copy URL', 'Copy Markdown', 'Delete file'].every((l) => mediaLabels.includes(l)), mediaLabels.join(', '));
    await page.keyboard.press('Escape');
    // Inputs keep the browser's own menu.
    await page.click('.tab-panels > .host:not([hidden]) input.search', { button: 'right' });
    await sleep(150);
    check('text fields keep the browser menu', !(await page.$('.ctx-menu')));

    // ---- Restore after reload -------------------------------------------------
    const urls = await page.$$eval('.tab', (els: Element[]) => els.length);
    await page.reload({ waitUntil: 'networkidle0' });
    await sleep(500);
    check('tabs survive a reload', (await tabCount()) === urls, `${urls} vs ${await tabCount()}`);

    // ---- Narrow screen: content fits ------------------------------------------
    await page.setViewport({ width: 820, height: 900 });
    await page.goto(BASE + '/dashboard/posts', { waitUntil: 'networkidle0' });
    await sleep(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check('no sideways scrolling on a narrow screen', !overflow);
    await page.screenshot({ path: join(OUT, 'ws-narrow.png') });
} finally {
    await browser.close();
}
for (const p of problems) console.log('  ' + p);
console.log(`\n${pass} passed, ${fail} failed${problems.length ? `, ${problems.length} console problem(s)` : ''}`);
if (fail || problems.length) process.exitCode = 1;
