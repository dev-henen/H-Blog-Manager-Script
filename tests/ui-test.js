// Drives the real dashboard in headless Chrome: logs in, visits every section,
// records console/page errors and failed requests, and saves screenshots.
const path = require('path');
const puppeteer = require(path.join(process.env.TEMP, 'penrook_icons', 'node_modules', 'puppeteer-core'));

const BASE = process.env.B || 'http://127.0.0.1:8000';
const OUT = process.env.OUT || path.join(__dirname, 'shots');
const PAGES = (process.env.PAGES || 'dashboard,dashboard/posts,dashboard/posts/new,dashboard/pages,dashboard/media,dashboard/subscribers,dashboard/appearance,dashboard/users,dashboard/settings,dashboard/settings/email,dashboard/system,dashboard/system/health,dashboard/system/tools,dashboard/account').split(',');
const SCHEME = process.env.SCHEME || 'light';

(async () => {
    require('fs').mkdirSync(OUT, { recursive: true });
    const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1366, height: 860 });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: SCHEME }]);
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${page.url()} :: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`[pageerror] ${page.url()} :: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) problems.push(`[http ${r.status()}] ${r.url()}`); });

    await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    await page.type('form[action="/login"] input[name=email]', process.env.EMAIL || 'admin@webmaster.com');
    await page.type('form[action="/login"] input[name=password]', process.env.PW || 'Penrook2026!');
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.focus('form[action="/login"] input[name=password]').then(() => page.keyboard.press('Enter'))]); // themes differ in their button markup

    for (const p of PAGES) {
        await page.goto(`${BASE}/${p}`, { waitUntil: 'networkidle0' });
        await new Promise((r) => setTimeout(r, 700));
        const title = await page.$eval('#page-title', (el) => el.textContent).catch(() => '(no title)');
        const errorBox = await page.$('.empty.error');
        if (errorBox) problems.push(`[view error] ${p} :: ${await page.evaluate((el) => el.textContent, errorBox)}`);
        const file = path.join(OUT, `${SCHEME}-${p.replace(/\//g, '_')}.png`);
        await page.screenshot({ path: file });
        console.log(`ok  ${p.padEnd(28)} title="${title}"`);
    }
    if (process.env.PUBLIC !== '0') {
        for (const p of ['', 'login']) {
            const pg = await browser.newPage();
            await pg.setViewport({ width: 1366, height: 860 });
            await pg.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: SCHEME }]);
            await pg.goto(`${BASE}/${p}`, { waitUntil: 'networkidle0' });
            await pg.screenshot({ path: path.join(OUT, `${SCHEME}-site_${p || 'home'}.png`) });
            await pg.close();
        }
    }
    await browser.close();
    console.log(problems.length ? `\n${problems.length} problem(s):\n` + problems.join('\n') : '\nno problems');
})().catch((e) => { console.error(e); process.exit(1); });
