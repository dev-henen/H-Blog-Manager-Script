// Client renderer parity: for each theme and a set of public pages, renders the page in
// Node with Twig.js (the same compiled client code the browser runs) from the context
// JSON, and compares it with the HTML the PHP engine sends.
//
//   node tests/client-render-test.ts      (Node 22.18+ runs TypeScript directly)
//
// Env: B (base URL), EMAIL, PW, THEMES (comma list; default all bundled), VERBOSE=1.
// Signs in to switch theme and render mode, and restores both at the end.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const BASE = process.env.B || 'http://127.0.0.1:8000';
const EMAIL = process.env.EMAIL || 'admin@webmaster.com';
const PW = process.env.PW || 'Penrook2026!';
const THEMES = (process.env.THEMES || 'default,metro,lumen,journal').split(',');

const require = createRequire(join(root, 'package.json'));
const Twig = require('twig');
vm.runInThisContext(readFileSync(join(root, 'shared/client/js/penrook-client.js'), 'utf8'));
const Client = (globalThis as any).PenrookClient;

// ---- HTTP with a cookie jar ------------------------------------------------
const jar = new Map<string, string>();
async function http(path: string, init: RequestInit & { anon?: boolean } = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (!init.anon && jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    headers.set('Origin', BASE);
    const res = await fetch(BASE + path, { ...init, headers, redirect: 'manual' });
    if (!init.anon) {
        for (const c of res.headers.getSetCookie()) {
            const [pair] = c.split(';');
            const i = pair.indexOf('=');
            jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
        }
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

// ---- Normalising HTML for comparison ---------------------------------------
function normalise(html: string): string {
    return html
        .replace(/<script id="penrook-client"[\s\S]*?<\/script>\s*/, '')
        .replace(/<script src="\/_penrook\/client\/[^"]*" defer><\/script>\s*/g, '')
        .replace(/&#0*39;|&apos;|&#x0*27;/gi, "'")
        .replace(/&quot;|&#0*34;|&#x0*22;/gi, '"')
        .replace(/&#x0*2F;|&#0*47;/gi, '/')
        .replace(/&#x0*3D;|&#0*61;/gi, '=')
        .replace(/&#x0*60;|&#0*96;/gi, '`')
        .replace(/\s+/g, ' ')
        .replace(/> </g, '><')
        .trim();
}

function firstDiff(a: string, b: string): string {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const from = Math.max(0, i - 120);
    return `at ${i}\n    server: …${a.slice(from, i + 160)}…\n    client: …${b.slice(from, i + 160)}…`;
}

// ---- Run -------------------------------------------------------------------
let pass = 0;
let fail = 0;

await http('/login');
const login = await http('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: EMAIL, password: PW, login: '1' }),
});
if (login.status !== 302) throw new Error('login failed: ' + login.status);
const shell = await (await http('/dashboard')).text();
csrf = /name="csrf-token" content="([^"]*)"/.exec(shell)?.[1] || '';
if (!csrf) throw new Error('no CSRF token');

const originalMode = (await api('GET', '/settings')).settings['site.render_mode'];
const themeList = await api('GET', '/themes');
const originalTheme = ((themeList.themes || themeList.items || []) as { slug: string; active: boolean }[])
    .find((t) => t.active)?.slug;
if (!originalTheme) throw new Error('could not tell the active theme');

// Pages to compare: built from the site's own content.
const posts = (await (await http('/api/v1/posts?per_page=3', { anon: true })).json()).data || [];
const pages = (await (await http('/api/v1/pages', { anon: true })).json()).data || [];
const tags = (await (await http('/api/v1/tags', { anon: true })).json()).data || [];
const paths = ['/', '/trends', '/view-more-posts', '/search?q=the', '/search?q=zzzznothing', '/404', '/no-such-page-xyz'];
for (const p of posts.slice(0, 2)) paths.push('/read/' + p.slug);
if (pages[0]) paths.push('/p/' + pages[0].slug);
if (tags[0]) paths.push('/tag/' + tags[0].slug);
// Pages of enabled features: each list page and its first item.
const features: string[] = (await (await http('/api/v1/site', { anon: true })).json()).features || [];
const routes: Record<string, string> = { downloads: 'downloads.apps', images: 'images.albums', video: 'video.videos', music: 'music.albums', streaming: 'streaming.streams', recipes: 'recipes.recipes' };
for (const f of features) {
    const coll = routes[f];
    if (!coll) continue;
    const list = (await (await http(`/api/v1/items/${coll}?per_page=1`, { anon: true })).json()).data || [];
    if (list[0]?.url) paths.push(list[0].url.replace(/\/[^/]+$/, ''), list[0].url);
}

try {
    await api('PUT', '/settings', { 'site.render_mode': 'client' });
    for (const theme of THEMES) {
        await api('POST', `/themes/${theme}/activate`);
        const tplRes = await http('/_penrook/templates', { anon: true });
        if (tplRes.status !== 200) throw new Error('templates: ' + tplRes.status);
        const { templates, version } = await tplRes.json();
        // A fresh Twig.js registry per theme (template ids are plain names).
        for (const key of Object.keys(require.cache)) if (key.includes(`${join('node_modules', 'twig')}`)) delete require.cache[key];
        const twig = require('twig');
        vm.runInThisContext(readFileSync(join(root, 'shared/client/js/penrook-client.js'), 'utf8'));
        const client = (globalThis as any).PenrookClient;
        let cfg: any = null;

        for (const path of paths) {
            const serverRes = await http(path, { anon: true });
            const serverHtml = await serverRes.text();
            if (!cfg) {
                const m = /<script id="penrook-client" type="application\/json">([\s\S]*?)<\/script>/.exec(serverHtml);
                if (!m) {
                    fail++;
                    console.log(`  FAIL ${theme} ${path}: no client config in the page`);
                    continue;
                }
                cfg = JSON.parse(m[1]);
                client.setup(twig, cfg);
                if (cfg.version !== version) console.log(`  warn ${theme}: page version ${cfg.version} != templates ${version}`);
            }
            const ctxRes = await http(path, { anon: true, headers: { 'X-Penrook-Render': 'context', Accept: 'application/json' } });
            const data = await ctxRes.json();
            let clientHtml = '';
            try {
                clientHtml = client.render(twig, templates, data.template, data.context);
            } catch (e) {
                fail++;
                console.log(`  FAIL ${theme} ${path}: render error ${(e as Error).message}`);
                continue;
            }
            const a = normalise(serverHtml);
            const b = normalise(clientHtml);
            if (serverRes.status !== ctxRes.status) {
                fail++;
                console.log(`  FAIL ${theme} ${path}: status ${serverRes.status} vs context ${ctxRes.status}`);
            } else if (a === b) {
                pass++;
                console.log(`  ok   ${theme} ${path}`);
            } else {
                fail++;
                console.log(`  FAIL ${theme} ${path}: HTML differs ${firstDiff(a, b)}`);
            }
        }
    }
} finally {
    await api('POST', `/themes/${originalTheme}/activate`);
    await api('PUT', '/settings', { 'site.render_mode': originalMode });
}

// Unit checks of the helpers against PHP results.
const unit: [string, unknown, unknown][] = [
    ['short_number 1234', Client.shortNumber(1234), '1.2K'],
    ['short_number 1000000', Client.shortNumber(1000000), '1M'],
    ['short_number 999', Client.shortNumber(999), '999'],
    ['bytes 1536', Client.bytes(1536), '1.5 KB'],
    ['bytes 10', Client.bytes(10), '10 B'],
    ['excerpt', Client.excerpt('<p>Hello <b>big</b> world</p><p>again &amp; again</p>', 14), 'Hello big…'],
    ['date ISO in zone', Client.formatDate(Client.toWall('2024-01-29T10:33:12Z', 'America/New_York'), 'M j, Y g:i a T', 'America/New_York'), 'Jan 29, 2024 5:33 am EST'],
    ['date local field', Client.formatDate(Client.toWall('2025-07-04T18:30', 'Europe/Berlin'), 'D, d M Y H:i P', 'Europe/Berlin'), 'Fri, 04 Jul 2025 18:30 +02:00'],
    ['date escape + S', Client.formatDate(Client.toWall('2025-03-02', 'UTC'), 'jS \\o\\f F', 'UTC'), '2nd of March'],
    ['date ISO week', Client.formatDate(Client.toWall('2021-01-03', 'UTC'), 'o-\\WW', 'UTC'), '2020-W53'],
];
for (const [name, got, want] of unit) {
    if (got === want) { pass++; console.log(`  ok   ${name}`); }
    else { fail++; console.log(`  FAIL ${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
