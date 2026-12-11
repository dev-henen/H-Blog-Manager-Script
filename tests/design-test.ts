// Drives the page designer in headless Chrome: new page from a layout, inserting layers, editing text,
// drag to reorder and into frames, resizing, free move with snapping, undo, dropping a section from the
// Insert panel, tablet overrides and reset, page settings, save and reload, save as section, page settings
// in Pages. Fails on console/page errors. Deletes the page and section it made.
//
//   node tests/design-test.ts     (Node 22.18+ runs TypeScript directly)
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
interface Layer { id: string; depth: number; name: string }
interface Box { x: number; y: number; w: number; h: number }

const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: ['--no-sandbox'],
});
let pageId = 0, sectionId = 0;
const page = await browser.newPage();
try {
    await page.setViewport({ width: 1600, height: 1000 });
    page.on('console', (m: Any) => { if (m.type() === 'error') problems.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e: Any) => problems.push(`[pageerror] ${e.message}`));
    page.on('dialog', (d: Any) => d.accept());

    await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
    await page.type('form[action="/login"] input[name=email]', process.env.EMAIL || 'admin@webmaster.com');
    await page.type('form[action="/login"] input[name=password]', process.env.PW || 'Penrook2026!');
    await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle0' }),
        page.focus('form[action="/login"] input[name=password]').then(() => page.keyboard.press('Enter')),
    ]);
    await page.evaluate(() => { localStorage.removeItem('penrook-workspace'); localStorage.removeItem('penrook-design-clipboard'); });

    const H = '.tab-panels > .host:not([hidden])';
    /** The dashboard API, from inside the page (session cookie + CSRF token). */
    const api = (path: string, method = 'GET', body?: unknown): Promise<Any> => page.evaluate(async (p: string, m: string, b: unknown) => {
        const csrf = (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement).content;
        const r = await fetch('/dashboard/api' + p, { method: m, headers: { 'X-CSRF-Token': csrf, Accept: 'application/json', ...(b ? { 'Content-Type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined });
        return r.json();
    }, path, method, body);
    /** Layer rows in tree order. */
    const layers = (): Promise<Layer[]> => page.$$eval(`${H} .dz-layer`, (els: HTMLElement[]) => els.map((e) => ({
        id: e.dataset.id as string, depth: Number(e.style.getPropertyValue('--d')), name: (e.querySelector('.dz-lname')?.textContent || '').trim(),
    })));
    const byName = async (re: RegExp): Promise<Layer | undefined> => (await layers()).find((l) => re.test(l.name));
    const childrenOf = async (id: string): Promise<Layer[]> => {
        const all = await layers();
        const i = all.findIndex((l) => l.id === id);
        const out: Layer[] = [];
        for (let j = i + 1; j < all.length && all[j].depth > all[i].depth; j++) if (all[j].depth === all[i].depth + 1) out.push(all[j]);
        return out;
    };
    /** A layer's box on the screen (page pixels), through the zoomed iframe. */
    const screenBox = (id: string): Promise<Box | null> => page.evaluate((h: string, pid: string) => {
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        const el = f.contentDocument?.querySelector(`[data-pd="${pid}"]`);
        if (!el) return null;
        const fr = f.getBoundingClientRect();
        const z = fr.width / f.offsetWidth;
        const r = el.getBoundingClientRect();
        return { x: fr.left + r.left * z, y: fr.top + r.top * z, w: r.width * z, h: r.height * z };
    }, H, id);
    /** A layer's box inside the canvas (design pixels). */
    const designBox = (id: string): Promise<Box | null> => page.evaluate((h: string, pid: string) => {
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        const el = f.contentDocument?.querySelector(`[data-pd="${pid}"]`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
    }, H, id);
    const zoom = (): Promise<number> => page.$eval(`${H} .dz-frame`, (f: HTMLIFrameElement) => f.getBoundingClientRect().width / f.offsetWidth);
    const canvasStyle = (id: string, prop: string): Promise<string> => page.evaluate((h: string, pid: string, p: string) => {
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        const el = f.contentDocument?.querySelector(`[data-pd="${pid}"]`) as HTMLElement | null;
        return el ? (f.contentWindow as Window).getComputedStyle(el).getPropertyValue(p) : '';
    }, H, id, prop);
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + 6, from.y + 6, { steps: 2 });
        await page.mouse.move(to.x, to.y, { steps: 12 });
        await sleep(60);
        await page.mouse.up();
        await sleep(150);
    };
    const selectLayer = async (id: string): Promise<void> => { await page.click(`${H} .dz-layer[data-id="${id}"] .dz-lname`); await sleep(120); };
    /** Set an inspector field and fire input + change. */
    const setField = (sel: string, value: string): Promise<void> => page.$eval(`${H} .dz-right ${sel}`, (el: HTMLInputElement, v: string) => {
        el.focus(); el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    const toastText = (): Promise<string> => page.$eval('#toasts', (el: Element) => el.textContent || '');
    const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    const findNode = (n: Any, id: string): Any => n.id === id ? n : (n.children || []).map((c: Any) => findNode(c, id)).find(Boolean);

    // ---- Every built-in layout and section passes the server's checks ---------------
    await page.goto(BASE + '/dashboard/design', { waitUntil: 'networkidle0' });
    const presetErrors: string[] = await page.evaluate(async () => {
        const src = (document.querySelector('script[type="module"][src*="/js/app.js"]') as HTMLScriptElement).src;
        const m = await import(src.replace(/app\.js.*$/, 'design/presets.js'));
        const csrf = (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement).content;
        const designs = [
            ...m.LAYOUTS.map((l: { id: string; build: () => unknown }) => ['layout ' + l.id, l.build()]),
            ...m.SECTIONS.map((x: { id: string; build: () => unknown }) => ['section ' + x.id, { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [x.build()] } }]),
        ];
        const errors: string[] = [];
        for (const [name, design] of designs) {
            const r = await fetch('/dashboard/api/pages/design/render', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ design }) });
            if (!r.ok) errors.push(name + ': ' + ((await r.json()).error?.message || r.status));
        }
        return errors;
    });
    check('built-in layouts and sections are valid', presetErrors.length === 0, presetErrors.join('; '));

    // A written page turned into layers keeps bold, italic and links, and passes the server's checks.
    const converted: { html: string; error: string } = await page.evaluate(async () => {
        const src = (document.querySelector('script[type="module"][src*="/js/app.js"]') as HTMLScriptElement).src;
        const { htmlToDesign } = await import(src.replace(/app\.js.*$/, 'design/convert.js'));
        const design = htmlToDesign('<p>Some <strong>bold</strong> and a <a href="/p/x">link</a>\nwrapped.</p><ul><li><em>One</em></li><li>Two</li></ul><blockquote><p>Quote <b>me</b></p></blockquote>', 'Written page', false);
        const csrf = (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement).content;
        const r = await fetch('/dashboard/api/pages/design/render', { method: 'POST', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ design }) });
        const j = await r.json();
        return { html: j.html || '', error: r.ok ? '' : (j.error?.message || String(r.status)) };
    });
    const body = converted.html.slice(converted.html.indexOf('<div class="pd-root">'));
    check('a written page converts with its formatting', !converted.error
        && body.includes('Some <strong>bold</strong> and a <a class="pd-link" href="/p/x">link</a> wrapped.')
        && body.includes('• <em>One</em><br>• Two') && body.includes('Quote <strong>me</strong>'), converted.error || body);

    // ---- New page from the Blank layout ---------------------------------------
    await page.goto(BASE + '/dashboard/design', { waitUntil: 'networkidle0' });
    await page.click(`${H} [data-new-page]`);
    await page.waitForSelector('dialog[open] [data-from="preset:blank"]');
    await sleep(250);
    await page.click('dialog[open] [data-from="preset:blank"]');
    await page.waitForSelector(`${H} .dz-frame`);
    await sleep(600);
    check('New page opens the designer in a tab', /\/dashboard\/design\/page\/new/.test(page.url()), page.url());
    check('settings show while nothing is selected', !!(await page.$(`${H} .dz-right [data-doc="title"]`)));

    // ---- Insert layers from the toolbar -----------------------------------------
    // Nothing selected: they go into the page; each new layer is selected, so the next goes after it,
    // and a new frame takes the next one inside.
    for (const k of ['heading', 'text', 'frame', 'button']) { await page.click(`${H} .dz-toolbar [data-insert="${k}"]`); await sleep(120); }
    const root0 = await childrenOf('root');
    check('toolbar inserts heading, text, frame', root0.map((l) => l.name).join('|') === 'Heading|Write something here.|Frame', root0.map((l) => l.name).join('|'));
    const heading = root0[0].id, para = root0[1].id, frame = root0[2].id;
    const inFrame = await childrenOf(frame);
    check('a new layer goes into the selected frame', inFrame.length === 1 && /Button/.test(inFrame[0].name), JSON.stringify(inFrame));
    const button = inFrame[0]?.id;

    // ---- Edit text in place ----------------------------------------------------
    const hb = center((await screenBox(heading)) as Box);
    await page.mouse.click(hb.x, hb.y, { clickCount: 2 });
    await sleep(200);
    const editing = await page.evaluate((h: string, id: string) => {
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        return f.contentDocument?.querySelector(`[data-pd="${id}"]`)?.hasAttribute('contenteditable');
    }, H, heading);
    check('double-click edits the text', !!editing);
    await page.keyboard.type('Designed by a test');
    await page.keyboard.press('Escape');
    await sleep(200);
    check('edited text becomes the layer', (await byName(/^Designed by a test$/))?.id === heading, JSON.stringify(await layers()));

    // ---- Rich text: Ctrl+B and a link from the formatting bar -------------------------------
    const innerHtml = (id: string): Promise<string> => page.evaluate((h: string, pid: string) => {
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        return f.contentDocument?.querySelector(`[data-pd="${pid}"]`)?.innerHTML || '';
    }, H, id);
    await page.mouse.click(hb.x, hb.y, { clickCount: 2 });
    await sleep(200);
    check('editing a text shows the formatting bar', !!(await page.$(`${H} .dz-textbar [data-fmt="bold"]`)));
    await page.keyboard.press('Home');
    await page.keyboard.down('Shift'); for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight'); await page.keyboard.up('Shift');
    await page.keyboard.down('Control'); await page.keyboard.press('b'); await page.keyboard.up('Control');
    await page.keyboard.press('End');
    await page.keyboard.down('Shift'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift');
    await page.click(`${H} .dz-textbar [data-fmt="link"]`);
    await page.waitForSelector('dialog[open] [data-href]');
    await page.$eval('dialog[open] [data-href]', (el: HTMLInputElement) => { el.value = '/p/about'; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.click('dialog[open] button[value="save"]');
    await sleep(300);
    await page.keyboard.press('Escape');
    await sleep(200);
    const rich = await innerHtml(heading);
    check('Ctrl+B makes the selection bold', rich.startsWith('<strong>Designed</strong>'), rich);
    check('the bar adds a link', rich.includes('<a class="pd-link" href="/p/about">test</a>'), rich);
    check('the bar goes away after editing', !(await page.$(`${H} .dz-textbar`)));

    // ---- Drag to reorder ---------------------------------------------------------
    const pb = (await screenBox(para)) as Box;
    const hb2 = (await screenBox(heading)) as Box;
    await drag(center(pb), { x: hb2.x + hb2.w / 2, y: hb2.y + 4 });
    const root1 = (await childrenOf('root')).map((l) => l.id);
    check('drag moves the text above the heading', root1.indexOf(para) === 0 && root1.indexOf(heading) === 1, JSON.stringify(root1));

    // ---- Drag into a frame -------------------------------------------------------
    const hb3 = (await screenBox(heading)) as Box;
    const fb = (await screenBox(frame)) as Box;
    await drag(center(hb3), { x: fb.x + fb.w / 2, y: fb.y + fb.h - 6 });
    const inFrame2 = (await childrenOf(frame)).map((l) => l.id);
    check('drag puts the heading into the frame', inFrame2.join() === [button, heading].join(), JSON.stringify(inFrame2));
    await page.screenshot({ path: join(OUT, 'design-layers.png') });

    // ---- Resize with a handle ------------------------------------------------------
    await selectLayer(frame);
    const w0 = ((await designBox(frame)) as Box).w;
    const z = await zoom();
    const fb2 = (await screenBox(frame)) as Box;
    const handle = await page.evaluate((h: string) => {
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        const el = f.contentDocument?.querySelector('.ov-h[data-h="e"]');
        if (!el) return null;
        const fr = f.getBoundingClientRect(), zz = fr.width / f.offsetWidth, r = el.getBoundingClientRect();
        return { x: fr.left + (r.left + r.width / 2) * zz, y: fr.top + (r.top + r.height / 2) * zz };
    }, H);
    check('selected layer shows resize handles', !!handle);
    if (handle) {
        await page.mouse.move(handle.x, handle.y);
        await page.mouse.down();
        await page.mouse.move(handle.x - 200 * z, handle.y, { steps: 10 });
        await page.mouse.up();
        await sleep(150);
    }
    const w1 = ((await designBox(frame)) as Box).w;
    check('dragging the right handle narrows the frame', Math.abs(w0 - 200 - w1) < 3, `${w0} -> ${w1}`);
    const wField = await page.$eval(`${H} .dz-right [data-key="w"][data-kind="size-num"]`, (el: HTMLInputElement) => el.value);
    check('inspector shows the fixed width', Math.abs(Number(wField) - w1) < 2, wField);
    void fb2;

    // ---- Free frame: move with snapping, undo ---------------------------------------
    await selectLayer('root');
    await page.click(`${H} .dz-toolbar [data-insert="frame"]`);
    await sleep(120);
    const free = (await childrenOf('root')).at(-1)?.id as string;
    await page.click(`${H} .dz-right [data-seg="layout"][data-val="free"]`);
    await sleep(150);
    await setField('[data-key="h"][data-kind="size-mode"]', 'fixed');
    await sleep(80);
    await setField('[data-key="h"][data-kind="size-num"]', '300');
    await sleep(120);
    await page.click(`${H} .dz-toolbar [data-insert="button"]`);
    await sleep(150);
    const fbtn = (await childrenOf(free))[0]?.id as string;
    check('a layer in a free frame gets a position', (await page.$eval(`${H} .dz-right [data-key="x"]`, (el: HTMLInputElement) => el.value)) === '24');
    const fr = (await designBox(free)) as Box, br = (await designBox(fbtn)) as Box;
    // Aim the button's centre 3px right of the frame's centre and 70px down: it snaps to the centre line.
    const targetX = fr.w / 2 - br.w / 2 + 3, targetY = 24 + 70;
    const zz = await zoom();
    const sb = (await screenBox(fbtn)) as Box;
    await drag(center(sb), { x: sb.x + sb.w / 2 + (targetX - 24) * zz, y: sb.y + sb.h / 2 + (targetY - 24) * zz });
    const x1 = Number(await page.$eval(`${H} .dz-right [data-key="x"]`, (el: HTMLInputElement) => el.value));
    const y1 = Number(await page.$eval(`${H} .dz-right [data-key="y"]`, (el: HTMLInputElement) => el.value));
    check('free move snaps to the frame centre', Math.abs(x1 - (fr.w / 2 - br.w / 2)) <= 1, `x=${x1}, centre=${fr.w / 2 - br.w / 2}`);
    check('free move follows the pointer', Math.abs(y1 - targetY) <= 8, `y=${y1}, aimed ${targetY}`);
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    await sleep(150);
    check('Ctrl+Z undoes the move', (await page.$eval(`${H} .dz-right [data-key="x"]`, (el: HTMLInputElement) => el.value)) === '24');
    await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('z'); await page.keyboard.up('Shift'); await page.keyboard.up('Control');
    await sleep(150);
    check('Ctrl+Shift+Z redoes it', Number(await page.$eval(`${H} .dz-right [data-key="x"]`, (el: HTMLInputElement) => el.value)) === x1);
    await page.screenshot({ path: join(OUT, 'design-free.png') });

    // ---- Several layers: align, drag together, marquee, draw a frame ----------------------------------
    await selectLayer(free);
    await page.click(`${H} .dz-toolbar [data-insert="button"]`);
    await sleep(150);
    const fbtn2 = (await childrenOf(free)).at(-1)?.id as string;
    const xOf = async (id: string): Promise<number> => { await selectLayer(id); return Number(await page.$eval(`${H} .dz-right [data-key="x"]`, (el: HTMLInputElement) => el.value)); };
    await selectLayer(fbtn);
    await page.keyboard.down('Shift');
    await page.click(`${H} .dz-layer[data-id="${fbtn2}"] .dz-lname`);
    await page.keyboard.up('Shift');
    await sleep(150);
    check('two layers in a free frame offer align', !!(await page.$(`${H} .dz-right [data-act="align-left"]`)));
    await page.click(`${H} .dz-right [data-act="align-left"]`);
    await sleep(200);
    const ax1 = await xOf(fbtn), ax2 = await xOf(fbtn2);
    check('align left lines them up', ax1 === ax2 && ax1 === Math.min(x1, 24), `${ax1} ${ax2}`);
    // Drag one of the two selected: both move.
    await selectLayer(fbtn);
    await page.keyboard.down('Shift');
    await page.click(`${H} .dz-layer[data-id="${fbtn2}"] .dz-lname`);
    await page.keyboard.up('Shift');
    await sleep(150);
    const gz = await zoom();
    const g1 = (await screenBox(fbtn2)) as Box;
    await page.keyboard.down('Alt'); // no snapping
    await drag(center(g1), { x: center(g1).x + 120 * gz, y: center(g1).y + 10 * gz });
    await page.keyboard.up('Alt');
    const mx1 = await xOf(fbtn), mx2 = await xOf(fbtn2);
    check('dragging one of several selected moves them all', mx1 === mx2 && Math.abs(mx1 - ax1 - 120) <= 3, `${ax1} -> ${mx1}, ${mx2}`);
    // Draw a frame in the free frame.
    const frb = (await screenBox(free)) as Box;
    await page.keyboard.press('Escape');
    await page.click(`${H} .dz-toolbar [data-cmd="draw"]`);
    check('the draw tool shows it is on', await page.$eval(`${H} [data-cmd="draw"]`, (b: Element) => b.classList.contains('on')));
    const dStart = { x: frb.x + 700 * gz, y: frb.y + 120 * gz };
    await page.mouse.move(dStart.x, dStart.y);
    await page.mouse.down();
    await page.mouse.move(dStart.x + 150 * gz, dStart.y + 80 * gz, { steps: 8 });
    await page.mouse.up();
    await sleep(250);
    const drawnId = (await childrenOf(free)).at(-1)?.id as string;
    const db = (await designBox(drawnId)) as Box;
    check('drawing makes a frame of that size', drawnId !== fbtn2 && Math.abs(db.w - 150) <= 3 && Math.abs(db.h - 80) <= 3, JSON.stringify(db));
    check('and the tool turns off', !(await page.$eval(`${H} [data-cmd="draw"]`, (b: Element) => b.classList.contains('on'))));
    // A selection box around the free frame selects the frame (not what is inside it).
    const rb = (await screenBox('root')) as Box;
    const fb3 = (await screenBox(free)) as Box;
    await page.mouse.move(rb.x + 4, fb3.y - 10);
    await page.mouse.down();
    await page.mouse.move(fb3.x + fb3.w + 8, fb3.y + fb3.h + 10, { steps: 10 });
    await page.mouse.up();
    await sleep(200);
    const picked = await page.$$eval(`${H} .dz-layer.on`, (els: HTMLElement[]) => els.map((e) => e.dataset.id));
    // Rulers: shown by default, Shift+R hides and shows them.
    const rulersOn = (): Promise<boolean> => page.$eval(`${H} .dz-center`, (el: Element) => el.classList.contains('rulers') && getComputedStyle(el.querySelector('.dz-ruler-top') as Element).display !== 'none');
    check('rulers are shown', await rulersOn());
    await page.keyboard.down('Shift'); await page.keyboard.press('R'); await page.keyboard.up('Shift');
    await sleep(150);
    check('Shift+R hides the rulers', !(await rulersOn()));
    await page.click(`${H} [data-cmd="rulers"]`);
    await sleep(150);
    check('the ruler button shows them again', await rulersOn());
    check('a selection box selects the frame inside it', picked.length === 1 && picked[0] === free, picked.join(','));

    // ---- Drop a built-in section from the Insert panel ---------------------------------
    await page.click(`${H} .dz-tabs [data-tab="insert"]`);
    await page.waitForSelector(`${H} [data-drag="preset:cta"]`);
    const dropAt = (await screenBox('root')) as Box;
    await page.evaluate((h: string, x: number, y: number) => {
        const dt = new DataTransfer();
        const src = document.querySelector(`${h} [data-drag="preset:cta"]`) as HTMLElement;
        src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        const f = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        const fr = f.getBoundingClientRect(), zz = fr.width / f.offsetWidth;
        const cx = (x - fr.left) / zz, cy = (y - fr.top) / zz;
        const doc = f.contentDocument as Document;
        const target = doc.elementFromPoint(cx, cy) || doc.body;
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: cx, clientY: cy }));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: cx, clientY: cy }));
    }, H, dropAt.x + dropAt.w / 2, dropAt.y + dropAt.h - 8);
    await sleep(250);
    const root2 = await childrenOf('root');
    check('dropping a section adds it at the end', root2.at(-1)?.name === 'Call to action', root2.map((l) => l.name).join('|'));
    await page.click(`${H} .dz-tabs [data-tab="layers"]`);

    // ---- Tablet override and reset -------------------------------------------------------
    await selectLayer(heading);
    await page.click(`${H} .dz-toolbar [data-bp="tablet"]`);
    await sleep(250);
    check('tablet makes the canvas 820px wide', (await page.$eval(`${H} .dz-frame`, (f: HTMLIFrameElement) => f.offsetWidth)) === 820);
    await setField('[data-key="size"][data-kind="num"]', '22');
    await sleep(150);
    check('a tablet change applies on tablet', (await canvasStyle(heading, 'font-size')) === '22px', await canvasStyle(heading, 'font-size'));
    check('and is marked as an override', !!(await page.$(`${H} .dz-right [data-row="size"].ovr [data-reset="size"]`)));
    await page.click(`${H} .dz-toolbar [data-bp="desktop"]`);
    await sleep(250);
    check('desktop keeps its own size', (await canvasStyle(heading, 'font-size')) === '40px', await canvasStyle(heading, 'font-size'));
    await page.click(`${H} .dz-toolbar [data-bp="tablet"]`);
    await sleep(250);
    await page.click(`${H} .dz-right [data-reset="size"]`);
    await sleep(150);
    check('reset goes back to the desktop value', (await canvasStyle(heading, 'font-size')) === '40px', await canvasStyle(heading, 'font-size'));
    check('and clears the mark', !(await page.$(`${H} .dz-right [data-row="size"].ovr`)));
    // A phone override that is kept.
    await page.click(`${H} .dz-toolbar [data-bp="phone"]`);
    await sleep(250);
    await setField('[data-key="size"][data-kind="num"]', '26');
    await sleep(150);
    await page.screenshot({ path: join(OUT, 'design-phone.png') });
    await page.click(`${H} .dz-toolbar [data-bp="desktop"]`);
    await sleep(250);

    // ---- An icon ---------------------------------------------------------------------------------
    await selectLayer('root');
    await page.click(`${H} .dz-toolbar [data-insert="icon"]`);
    await sleep(150);
    const iconId = (await childrenOf('root')).at(-1)?.id as string;
    await page.type(`${H} .dz-right .dz-icon-filter`, 'hea');
    await sleep(100);
    const shown = await page.$$eval(`${H} .dz-right [data-icon]:not([hidden])`, (els: HTMLElement[]) => els.map((e) => e.dataset.icon));
    check('icon search filters the set', shown.length === 1 && shown[0] === 'heart', shown.join(','));
    await page.click(`${H} .dz-right [data-icon="heart"]`);
    await sleep(120);
    await setField('[data-key="color"][data-kind="color-text"]', '#ff4545');
    await sleep(150);
    check('the icon shows on the canvas in its colour', (await innerHtml(iconId)).includes('M12 20s-7.5') && (await canvasStyle(iconId, 'color')) === 'rgb(255, 69, 69)', await canvasStyle(iconId, 'color'));
    check('icon layer is named after its icon', (await childrenOf('root')).at(-1)?.name === 'Icon: heart');

    // ---- A bundled font -----------------------------------------------------------------------------
    await selectLayer(heading);
    await setField('[data-key="font"]', 'playfair');
    const fontLoaded = await page.waitForFunction((h: string) => {
        const fr = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        const d = fr.contentDocument as Document;
        return [...d.fonts].some((x) => x.family.replace(/"/g, '') === 'Playfair Display' && x.status === 'loaded');
    }, { timeout: 5000 }, H).then(() => true).catch(() => false);
    check('a bundled font loads in the canvas', fontLoaded && (await canvasStyle(heading, 'font-family')).includes('Playfair Display'), await canvasStyle(heading, 'font-family'));

    // ---- A form ----------------------------------------------------------------------------------
    await selectLayer('root');
    await page.click(`${H} .dz-toolbar [data-insert="form"]`);
    await sleep(150);
    const formId = (await childrenOf('root')).at(-1)?.id as string;
    check('a new form has name, email and message', (await page.$$(`${H} .dz-right .dz-ff`)).length === 3);
    await setField('.dz-ff[data-i="0"] [data-ff="label"]', 'Your name');
    await page.click(`${H} .dz-right [data-ff-act="add"]`);
    await sleep(150);
    await setField('.dz-ff[data-i="3"] [data-ff="kind"]', 'select');
    await sleep(150);
    await setField('.dz-ff[data-i="3"] [data-ff="label"]', 'Topic');
    await setField('.dz-ff[data-i="3"] [data-ff="options"]', 'Sales\nSupport');
    await sleep(150);
    const formHtml = await innerHtml(formId);
    check('the form shows its fields on the canvas', formHtml.includes('>Your name<') && formHtml.includes('<option>Support</option>'), formHtml.slice(0, 200));

    // ---- Page settings and save -----------------------------------------------------------
    await selectLayer('root');
    await page.keyboard.press('Escape');
    await sleep(150);
    check('Esc from the page shows its settings', !!(await page.$(`${H} .dz-right [data-doc="title"]`)));
    const stamp = Date.now().toString(36);
    await setField('[data-doc="title"]', 'Design test ' + stamp);
    await setField('[data-doc="slug"]', 'design-test-' + stamp);
    await page.click(`${H} .dz-right [data-doc-layout="canvas"]`);
    await sleep(100);
    check('unsaved changes show in the tab title', /•/.test(await page.$eval(`${H} .host-title`, (el: Element) => el.textContent || '')));
    await page.click(`${H} [data-dz-save]`);
    await page.waitForFunction(() => /\/dashboard\/design\/page\/\d+$/.test(location.pathname), { timeout: 5000 }).catch(() => {});
    pageId = Number((page.url().match(/\/design\/page\/(\d+)/) || [])[1] || 0);
    check('save creates the page', pageId > 0, page.url() + ' ' + (await toastText()));
    check('title loses the unsaved mark', !/•/.test(await page.$eval(`${H} .host-title`, (el: Element) => el.textContent || '')));

    const saved = pageId ? (await api(`/pages/${pageId}`)).page : null;
    if (saved) {
        const d = saved.design;
        check('saved: settings', saved.slug === 'design-test-' + stamp && saved.layout === 'canvas', `${saved.slug} ${saved.layout}`);
        check('saved: layer order', d.root.children.map((c: Any) => c.id).slice(0, 3).join() === [para, frame, free].join());
        check('saved: frame holds button and heading', findNode(d.root, frame).children.map((c: Any) => c.id).join() === [button, heading].join());
        check('saved: edited text', findNode(d.root, heading).text === 'Designed by a test');
        check('saved: formatting', JSON.stringify(findNode(d.root, heading).marks) === JSON.stringify([{ s: 0, e: 8, b: true }, { s: 14, e: 18, href: '/p/about' }]), JSON.stringify(findNode(d.root, heading).marks));
        check('saved: resized width', Math.abs(Number(findNode(d.root, frame).style.w) - w1) < 2, JSON.stringify(findNode(d.root, frame).style));
        const h = findNode(d.root, heading);
        check('saved: tablet reset, phone kept', !h.tablet?.size && h.phone?.size === 26, JSON.stringify({ tablet: h.tablet, phone: h.phone }));
        check('saved: icon', findNode(d.root, iconId)?.icon === 'heart' && findNode(d.root, iconId)?.style.color === '#ff4545', JSON.stringify(findNode(d.root, iconId)));
        check('saved: form fields', JSON.stringify(findNode(d.root, formId)?.fields.map((x: Any) => [x.id, x.kind, x.label])) === JSON.stringify([['name', 'text', 'Your name'], ['email', 'email', 'Email'], ['message', 'textarea', 'Message'], ['field', 'select', 'Topic']]), JSON.stringify(findNode(d.root, formId)?.fields));
        check('saved: free position', findNode(d.root, fbtn).style.x === mx1, JSON.stringify(findNode(d.root, fbtn).style));
        const html = await page.evaluate(async (id: number) => (await fetch(`/preview/page/${id}`)).text(), pageId);
        check('preview renders the design', html.includes('<strong>Designed</strong> by a <a class="pd-link" href="/p/about">test</a>'), html.slice(html.indexOf('pd-root'), html.indexOf('pd-root') + 300));
    }

    // ---- A visitor sends the form ----------------------------------------------------------------------
    if (pageId) {
        const anon = await (browser.createBrowserContext ? browser.createBrowserContext() : browser.createIncognitoBrowserContext());
        const v = await anon.newPage();
        v.on('pageerror', (e: Any) => problems.push(`[visitor pageerror] ${e.message}`));
        await v.goto(BASE + '/p/design-test-' + stamp, { waitUntil: 'networkidle0' });
        await v.type(`#pdf-${formId}-name`, 'Ada Lovelace');
        await v.type(`#pdf-${formId}-email`, 'ada@example.com');
        await v.type(`#pdf-${formId}-message`, 'Hello from the test.');
        await v.select(`#pdf-${formId}-field`, 'Support');
        await Promise.all([v.waitForNavigation({ waitUntil: 'networkidle0' }), v.click(`#pdf-${formId} .pd-submit`)]);
        const after = await v.evaluate((id: string) => ({
            hash: location.hash,
            ok: document.getElementById(`pdf-${id}-ok`) ? getComputedStyle(document.getElementById(`pdf-${id}-ok`) as Element).display : 'no form (rate limit reached? '+ document.title + ')',
            field: document.getElementById(`pdf-${id}-name`) ? getComputedStyle(document.getElementById(`pdf-${id}-name`)?.parentElement as Element).display : '',
        }), formId);
        check('a visitor sends the form and sees the message', after.hash === `#pdf-${formId}-ok` && after.ok === 'block' && after.field === 'none', JSON.stringify(after));
        await anon.close();

        await page.goto(BASE + '/dashboard/design?tab=entries', { waitUntil: 'networkidle0' });
        await page.waitForSelector(`${H} .fe`);
        const entry = await page.$eval(`${H} .fe`, (el: HTMLElement) => ({ text: el.textContent || '', unread: el.classList.contains('unread') }));
        check('the entry shows in Form entries, unread', entry.unread && entry.text.includes('Ada Lovelace') && entry.text.includes('Support'), entry.text.slice(0, 200));
        check('the tab shows the unread count', Number(await page.$eval(`${H} [data-unread]`, (el: HTMLElement) => el.hidden ? '0' : el.textContent)) >= 1);
        await page.click(`${H} .fe summary`);
        await sleep(400);
        check('opening an entry marks it read', !(await page.$eval(`${H} .fe`, (el: HTMLElement) => el.classList.contains('unread'))));
        check('an entry with an email offers a reply', !!(await page.$(`${H} .fe a[href="mailto:ada@example.com"]`)));
        await page.screenshot({ path: join(OUT, 'design-entries.png') });
        await page.click(`${H} .fe [data-delete]`);
        await page.waitForSelector('dialog[open]');
        await sleep(200);
        await page.click('dialog[open] footer .btn:last-child');
        await sleep(600);
        const left = (await api('/forms/entries?form=' + formId)).entries.length;
        check('deleting an entry', left === 0, String(left));
        await page.goto(BASE + '/dashboard/design/page/' + pageId, { waitUntil: 'networkidle0' });
    }

    // ---- Reload keeps the tab and the design ------------------------------------------------
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector(`${H} .dz-frame`);
    await sleep(600);
    check('designer reopens after a reload', !!(await byName(/^Designed by a test$/)));

    // ---- Save as section ------------------------------------------------------------------------
    const cta = (await byName(/^Call to action$/)) as Layer;
    const cb = (await screenBox(cta.id)) as Box;
    await selectLayer(cta.id);
    await page.mouse.click(cb.x + 6, cb.y + 6, { button: 'right' });
    await page.waitForSelector('.ctx-menu');
    for (const it of await page.$$('.ctx-menu .ctx-item')) {
        if ((await it.evaluate((e: Element) => e.textContent || '')).includes('Save as section')) { await it.click(); break; }
    }
    await page.waitForSelector('dialog[open] [data-name]');
    await page.$eval('dialog[open] [data-name]', (el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, 'Test band ' + stamp);
    await page.click('dialog[open] button[value="save"]');
    await sleep(500);
    const lib = (await api('/design/library?kind=section')).items as Any[];
    sectionId = lib.find((i) => i.name === 'Test band ' + stamp)?.id ?? 0;
    check('save as section stores it', sectionId > 0, lib.map((i) => i.name).join(', '));
    await page.click(`${H} .dz-tabs [data-tab="insert"]`);
    await page.waitForSelector(`${H} [data-drag="lib:${sectionId}"]`, { timeout: 3000 }).catch(() => {});
    check('saved section is offered under Insert', !!(await page.$(`${H} [data-drag="lib:${sectionId}"]`)));

    // ---- Linked sections: inserting a saved section links it; changing the section updates the page -------
    await page.click(`${H} .dz-tabs [data-tab="layers"]`);
    await selectLayer('root');
    await page.click(`${H} .dz-tabs [data-tab="insert"]`);
    await page.waitForSelector(`${H} [data-add="lib:${sectionId}"]`);
    await page.click(`${H} [data-add="lib:${sectionId}"]`);
    await sleep(250);
    await page.click(`${H} .dz-tabs [data-tab="layers"]`);
    const link = (await childrenOf('root')).at(-1) as Layer;
    const linkHtml = await innerHtml(link.id);
    check('a saved section is inserted as a link', link.name === 'Test band ' + stamp && linkHtml.includes('Ready to start?') && !linkHtml.includes('data-pd='), link.name + ' ' + linkHtml.slice(0, 120));
    check('a link has no layers of its own', (await childrenOf(link.id)).length === 0);
    await page.click(`${H} [data-dz-save]`);
    await sleep(700);
    const sec = (await api('/design/library/' + sectionId)).item;
    const changed = JSON.parse(JSON.stringify(sec.design).replace('Ready to start?', 'Changed in the section'));
    const upd = await api('/design/library/' + sectionId, 'PUT', { name: sec.name, description: '', design: changed });
    check('saving the section updates pages that link to it', upd.pages_updated >= 1 && /updated/.test(upd.message || ''), JSON.stringify(upd).slice(0, 160));
    const pub = await page.evaluate(async (u: string) => (await fetch(u)).text(), '/p/design-test-' + stamp);
    check('the page shows the new version', pub.includes('Changed in the section'));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector(`${H} .dz-frame`);
    await sleep(500);
    check('the designer shows the new version', (await innerHtml(link.id)).includes('Changed in the section'));
    // Deleting the section leaves a copy where it was linked.
    await api('/design/library/' + sectionId, 'DELETE');
    sectionId = 0;
    const after = (await api(`/pages/${pageId}`)).page;
    const copied = findNode(after.design.root, link.id);
    check('deleting the section leaves a copy in the page', copied?.type === 'frame' && JSON.stringify(copied).includes('Changed in the section'), JSON.stringify(copied).slice(0, 120));
    const pub2 = await page.evaluate(async (u: string) => (await fetch(u)).text(), '/p/design-test-' + stamp);
    check('and the page still shows it', pub2.includes('Changed in the section'));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector(`${H} .dz-frame`);
    await sleep(500);

    // ---- A layout with sections ------------------------------------------------------------------
    await page.goto(BASE + '/dashboard/design/page/new?from=preset:landing', { waitUntil: 'networkidle0' });
    await page.waitForSelector(`${H} .dz-frame`);
    await sleep(500);
    const names = (await childrenOf('root')).map((l) => l.name);
    check('Landing layout starts with its sections', ['Hero with image', 'Features', 'Numbers'].every((n) => names.includes(n)), names.join('|'));
    await page.screenshot({ path: join(OUT, 'design-landing.png') });

    // ---- The theme's look in the canvas, and its colours as swatches --------------------------------
    const canvasBg = (): Promise<string> => page.evaluate((h: string) => {
        const fr = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        return (fr.contentWindow as Window).getComputedStyle((fr.contentDocument as Document).body).backgroundColor;
    }, H);
    await page.waitForFunction((h: string) => {
        const fr = document.querySelector(`${h} .dz-frame`) as HTMLIFrameElement;
        return !!fr.contentDocument?.querySelector('link[rel="stylesheet"]');
    }, { timeout: 5000 }, H).catch(() => {});
    await sleep(300);
    check('the canvas shows the theme look', (await canvasBg()) !== 'rgb(255, 255, 255)', await canvasBg());
    const headline = (await byName(/^Make something/)) as Layer;
    await selectLayer(headline.id);
    const swatches = await page.$$eval(`${H} .dz-right [data-swatch="color"]`, (els: HTMLElement[]) => els.map((e) => e.dataset.val as string));
    check('colour settings offer the theme colours', swatches.length >= 3, swatches.join(','));
    if (swatches.length) {
        await page.click(`${H} .dz-right [data-swatch="color"][data-val="${swatches[swatches.length - 1]}"]`);
        await sleep(200);
        const hex = swatches[swatches.length - 1];
        const rgb = `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
        check('a swatch sets the colour', (await canvasStyle(headline.id, 'color')) === rgb, await canvasStyle(headline.id, 'color'));
    }
    await selectLayer('root');
    await page.keyboard.press('Escape');
    await sleep(150);
    await page.click(`${H} .dz-right [data-doc-layout="canvas"]`);
    await sleep(250);
    check('a full-canvas page shows the plain page', (await canvasBg()) === 'rgb(255, 255, 255)', await canvasBg());
    await page.click(`${H} .dz-right [data-doc-layout="theme"]`);
    await sleep(250);

    // ---- Touch: tap selects, dragging the selected layer moves it, a swipe elsewhere scrolls ---------
    await page.setViewport({ width: 1600, height: 1000, hasTouch: true });
    await sleep(400);
    // Turning on touch reloads the page: the designer offers the unsaved changes made above. Decline.
    if (await page.waitForSelector('dialog[open]', { timeout: 3000 }).then(() => true).catch(() => false)) {
        await page.click('dialog[open] footer .btn:first-child');
        await sleep(400);
    }
    const numbers = (await byName(/^Numbers$/)) as Layer, features = (await byName(/^Features$/)) as Layer;
    const nb = (await screenBox(numbers.id)) as Box;
    await page.touchscreen.tap(nb.x + 40, nb.y + 4);
    await sleep(250);
    check('touch: a tap selects', (await page.$eval(`${H} .dz-layer.on`, (e: HTMLElement) => e.dataset.id)) === numbers.id);
    const ftop = ((await screenBox(features.id)) as Box).y;
    await page.touchscreen.touchStart(nb.x + 40, nb.y + 4);
    for (let i = 1; i <= 12; i++) { await page.touchscreen.touchMove(nb.x + 40, nb.y + 4 + (ftop - 6 - nb.y - 4) * i / 12); await sleep(16); }
    await page.touchscreen.touchEnd();
    await sleep(300);
    const touchOrder = (await childrenOf('root')).map((l) => l.id);
    check('touch: dragging the selected layer moves it', touchOrder.indexOf(numbers.id) === touchOrder.indexOf(features.id) - 1, (await childrenOf('root')).map((l) => l.name).join('|'));
    const top0 = await page.$eval(`${H} .dz-canvas`, (e: HTMLElement) => e.scrollTop);
    const tb = (await screenBox(features.id)) as Box;
    await page.touchscreen.touchStart(tb.x + 40, tb.y + tb.h / 2);
    for (let i = 1; i <= 10; i++) { await page.touchscreen.touchMove(tb.x + 40, tb.y + tb.h / 2 - i * 20); await sleep(16); }
    await page.touchscreen.touchEnd();
    await sleep(400);
    check('touch: a swipe on other layers scrolls', (await page.$eval(`${H} .dz-canvas`, (e: HTMLElement) => e.scrollTop)) > top0);
    check('touch: and moves nothing', (await childrenOf('root')).map((l) => l.id).join() === touchOrder.join());
    await page.setViewport({ width: 1600, height: 1000 });

    // ---- The page's card in Design shows its preview ----------------------------------------------
    if (pageId) {
        await page.goto(BASE + '/dashboard/design', { waitUntil: 'networkidle0' });
        await page.waitForSelector(`${H} iframe[src="/preview/page/${pageId}"]`);
        await page.$eval(`${H} iframe[src="/preview/page/${pageId}"]`, (f: HTMLIFrameElement) => f.scrollIntoView());
        const thumb = await page.waitForFunction((id: number) => {
            const f = document.querySelector(`iframe[src="/preview/page/${id}"]`) as HTMLIFrameElement | null;
            return f?.contentDocument?.body?.textContent?.includes('Designed by a test') ?? false;
        }, { timeout: 5000 }, pageId).then(() => true).catch(() => false);
        check('page card shows the page preview', thumb);
    }

    // ---- Page settings in Pages --------------------------------------------------------------------
    if (pageId) {
        await page.goto(BASE + `/dashboard/pages/${pageId}`, { waitUntil: 'networkidle0' });
        await sleep(400);
        const title = await page.$eval(`${H} input[name=title], ${H} .title-input`, (el: HTMLInputElement) => el.value).catch(() => '');
        check('Pages opens the page settings', title === 'Design test ' + stamp, title);
    }

    // ---- Unsaved work is kept in the browser and offered after a reload -------------------------------
    if (pageId) {
        await page.goto(BASE + '/dashboard/design/page/' + pageId, { waitUntil: 'networkidle0' });
        await page.waitForSelector(`${H} .dz-frame`);
        await sleep(500);
        await selectLayer(para);
        await setField('[data-prop="text"]', 'Unsaved words');
        await sleep(1400);
        await page.reload({ waitUntil: 'networkidle0' });
        const offered = await page.waitForSelector('dialog[open]', { timeout: 5000 }).then(() => true).catch(() => false);
        check('unsaved changes are offered after a reload', offered && /unsaved changes/i.test(await page.$eval('dialog[open]', (d: Element) => d.textContent || '')));
        if (offered) {
            await page.click('dialog[open] footer .btn:last-child');
            await sleep(600);
            check('and come back', !!(await byName(/^Unsaved words$/)), (await layers()).map((l) => l.name).join('|').slice(0, 200));
        }
    }
} finally {
    if (pageId) await page.evaluate(async (id: number) => {
        const csrf = (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null)?.content || '';
        await fetch(`/dashboard/api/pages/${id}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' } });
    }, pageId).catch(() => {});
    if (sectionId) await page.evaluate(async (id: number) => {
        const csrf = (document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null)?.content || '';
        await fetch(`/dashboard/api/design/library/${id}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' } });
    }, sectionId).catch(() => {});
    await browser.close();
}
for (const p of problems) console.log('  ' + p);
console.log(`\n${pass} passed, ${fail} failed${problems.length ? `, ${problems.length} console problem(s)` : ''}`);
if (fail || problems.length) process.exitCode = 1;
