// Pins the runtimes Penrook Server downloads (exact files and checksums) into
// desktop/src/Penrook.Server.Core/catalogue.json. Run by a maintainer when updating them:
//
//   node desktop/tools/update-catalogue.mjs
//
// Checksums come from the publishers where they give one (GitHub's asset digests, windows.php.net's
// releases.json); the static PHP builds publish none, so this script downloads them and records their SHA-256.
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PHP_SERIES = '8.4';
const POSTGRES_MAJOR = '18';
const PLATFORMS = ['win-x64', 'win-arm64', 'osx-x64', 'osx-arm64', 'linux-x64', 'linux-arm64'];

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'src', 'Penrook.Server.Core', 'catalogue.json');

async function json(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'penrook-catalogue', Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.json();
}
async function sha256Of(url) {
    const res = await fetch(url, { headers: { 'User-Agent': 'penrook-catalogue' } });
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
}
const digest = (asset) => (asset.digest || '').replace(/^sha256:/, '');
async function release(repo, tag = 'latest') {
    return json(`https://api.github.com/repos/${repo}/releases/${tag === 'latest' ? 'latest' : 'tags/' + tag}`);
}
function asset(rel, name) {
    const a = rel.assets.find((x) => x.name === name);
    if (!a) throw new Error(`${rel.tag_name}: no ${name}`);
    return { url: a.browser_download_url, sha256: digest(a) };
}

// ---- Caddy
const caddy = await release('caddyserver/caddy');
const cv = caddy.tag_name.replace(/^v/, '');
const caddyName = { 'win-x64': 'windows_amd64.zip', 'win-arm64': 'windows_arm64.zip', 'osx-x64': 'mac_amd64.tar.gz', 'osx-arm64': 'mac_arm64.tar.gz', 'linux-x64': 'linux_amd64.tar.gz', 'linux-arm64': 'linux_arm64.tar.gz' };
const caddyEntry = { version: cv, platforms: {} };
for (const p of PLATFORMS) caddyEntry.platforms[p] = [{ ...asset(caddy, `caddy_${cv}_${caddyName[p]}`), into: '' }];

// ---- cloudflared (single binaries, except macOS archives)
const cf = await release('cloudflare/cloudflared');
const cfName = { 'win-x64': 'cloudflared-windows-amd64.exe', 'win-arm64': 'cloudflared-windows-amd64.exe', 'osx-x64': 'cloudflared-darwin-amd64.tgz', 'osx-arm64': 'cloudflared-darwin-arm64.tgz', 'linux-x64': 'cloudflared-linux-amd64', 'linux-arm64': 'cloudflared-linux-arm64' };
const cfEntry = { version: cf.tag_name, platforms: {} };
for (const p of PLATFORMS) {
    const n = cfName[p];
    cfEntry.platforms[p] = [{ ...asset(cf, n), into: '', ...(n.endsWith('.tgz') ? {} : { saveAs: p.startsWith('win') ? 'cloudflared.exe' : 'cloudflared' }) }];
}

// ---- PostgreSQL (portable builds)
const tags = await json('https://api.github.com/repos/theseus-rs/postgresql-binaries/tags?per_page=100');
const pgTag = tags.map((t) => t.name).find((t) => t.startsWith(POSTGRES_MAJOR + '.'));
const pg = await release('theseus-rs/postgresql-binaries', pgTag);
const pgTriple = { 'win-x64': 'x86_64-pc-windows-msvc.zip', 'win-arm64': 'aarch64-pc-windows-msvc.zip', 'osx-x64': 'x86_64-apple-darwin.tar.gz', 'osx-arm64': 'aarch64-apple-darwin.tar.gz', 'linux-x64': 'x86_64-unknown-linux-gnu.tar.gz', 'linux-arm64': 'aarch64-unknown-linux-gnu.tar.gz' };
const pgEntry = { version: pgTag, platforms: {} };
for (const p of PLATFORMS) pgEntry.platforms[p] = [{ ...asset(pg, `postgresql-${pgTag}-${pgTriple[p]}`), into: '', strip: 1 }];

// ---- PHP: official Windows builds (php-cgi), static builds with PHP-FPM elsewhere
const win = (await (await fetch('https://windows.php.net/downloads/releases/releases.json')).json())[PHP_SERIES];
const winZip = win['nts-vs17-x64'] || win['nts-vs16-x64'];
const listing = await json('https://dl.static-php.dev/static-php-cli/common/?format=json');
const re = new RegExp(`^php-(${PHP_SERIES.replace('.', '\\.')}\\.\\d+)-fpm-linux-x86_64\\.tar\\.gz$`);
const staticVersions = listing.map((x) => x.name.match(re)?.[1]).filter(Boolean).sort((a, b) => Number(a.split('.')[2]) - Number(b.split('.')[2]));
const sv = staticVersions.at(-1);
const phpEntry = { version: win.version, staticVersion: sv, platforms: {} };
const winFile = { url: `https://windows.php.net/downloads/releases/${winZip.zip.path}`, sha256: winZip.zip.sha256, into: '' };
phpEntry.platforms['win-x64'] = [winFile];
phpEntry.platforms['win-arm64'] = [winFile];
const staticOs = { 'osx-x64': 'macos-x86_64', 'osx-arm64': 'macos-aarch64', 'linux-x64': 'linux-x86_64', 'linux-arm64': 'linux-aarch64' };
for (const [p, os] of Object.entries(staticOs)) {
    const files = [];
    for (const sapi of ['cli', 'fpm']) {
        const url = `https://dl.static-php.dev/static-php-cli/common/php-${sv}-${sapi}-${os}.tar.gz`;
        process.stdout.write(`hashing ${url}\n`);
        files.push({ url, sha256: await sha256Of(url), into: '' });
    }
    phpEntry.platforms[p] = files;
}

const catalogue = {
    note: 'Generated by desktop/tools/update-catalogue.mjs. Every file is checked against its SHA-256 before use.',
    updated: new Date().toISOString().slice(0, 10),
    components: { php: phpEntry, caddy: caddyEntry, postgres: pgEntry, cloudflared: cfEntry },
};
writeFileSync(out, JSON.stringify(catalogue, null, 2) + '\n');
console.log(`wrote ${out}: php ${win.version}/${sv}, caddy ${cv}, postgres ${pgTag}, cloudflared ${cf.tag_name}`);
