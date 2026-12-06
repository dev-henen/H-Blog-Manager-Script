/* System: updates, health, tools (cache, backups, migrations, jobs) and activity log. */
import { api, upload, html, raw, esc, toast, showError, confirmDialog, fmtDate, timeAgo, bytes, num, download, pager, can, $, field, target, skeleton } from '../ui.js';
import type { PageMeta, ViewContext } from '../ui.js';
import { icon } from '../icons.js';

/** GET /updates (Updater::status). */
interface UpdateStatus {
    current: string;
    available: boolean;
    installable: boolean;
    latest: { version: string; notes?: string; html_url?: string } | null;
    last_check: number | null;
    repo: string;
    mode: string;
    requirements: Record<string, boolean>;
    last_result: { ok: boolean; from?: string; to?: string; error?: string; at: number } | null;
    backups: { name: string; size: number; created: number }[];
    message?: string;
}

/** GET /system/cache (Maintenance::cacheStatus). */
interface CacheStatus {
    configured: string;
    active: string;
    fallback_reason: string | null;
    stats: { location?: string; version?: string; memory?: string; client?: string; hit_rate?: number | null; entries?: number; size?: number };
    page_ttl: number;
    redis: { host: string; port: number; database: number; prefix: string; password: string };
    redis_client: string;
    warm_paths: number;
    message?: string;
}

type Tab = 'updates' | 'health' | 'cache' | 'tools' | 'activity';
import { setHeader } from '../app.js';

const TABS: Record<Tab, string> = { updates: 'Updates', health: 'Health', cache: 'Cache', tools: 'Tools & backups', activity: 'Activity log' };

export async function render(root: HTMLElement, { params }: ViewContext): Promise<void> {
    setHeader('System');
    const tab: Tab = params[0] in TABS ? params[0] as Tab : 'updates';
    root.innerHTML = `<nav class="tabs">${Object.entries(TABS).map(([k, l]) => `<a href="/dashboard/system/${k}" data-nav class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav><div data-body>${skeleton('rows', 5)}</div>`;
    const body = $(root, '[data-body]');
    ({ updates, health, cache, tools, activity })[tab](body);
}

/* Cache: driver status, warm-up and switching between files and Redis. */
async function cache(body: HTMLElement): Promise<void> {
    let c: CacheStatus;
    const draw = () => {
        const st = c.stats || {};
        const redis = c.redis;
        const isRedis = c.configured === 'redis';
        body.innerHTML = html`
            ${c.fallback_reason ? html`<div class="callout error"><strong>Redis is configured but unreachable</strong>, so the site is caching in files: ${c.fallback_reason}</div>` : ''}
            <div class="cols-2">
                <section class="panel"><h3>Status</h3><dl class="facts">
                    <dt>Storage</dt><dd>${c.active === 'redis' ? 'Redis' : 'Files'}${c.active !== c.configured ? html` <span class="badge red">fallback</span>` : ''} <small class="muted">${st.location || ''}</small></dd>
                    ${c.active === 'redis'
                        ? html`<dt>Redis</dt><dd>${st.version ? 'v' + st.version : ''} · ${st.memory || '?'} used · ${st.client}</dd>
                               <dt>Hit rate</dt><dd>${st.hit_rate === null || st.hit_rate === undefined ? '—' : st.hit_rate + '%'}</dd>`
                        : html`<dt>Entries</dt><dd>${num(st.entries || 0)} · ${bytes(st.size || 0)}</dd>`}
                    <dt>Page cache</dt><dd>${c.page_ttl > 0 ? html`${c.page_ttl}s per page` : html`<strong>off</strong>`} (<a href="/dashboard/settings/advanced" data-nav>change</a>)</dd>
                    <dt>Warm-up</dt><dd>${c.warm_paths} key pages are pre-rendered after every change</dd></dl>
                    <div class="row-actions"><button class="btn ghost" data-warm>Warm cache now</button><button class="btn ghost" data-clear>Clear cache</button></div></section>
                ${can('manage_settings') ? html`<form class="panel form" data-driver novalidate><h3>Storage</h3>
                    <p class="muted small">Files work everywhere. Redis is faster on busy sites and shares the cache between servers. If Redis ever goes down, Penrook switches to files by itself.</p>
                    <div class="seg" role="radiogroup" aria-label="Cache storage">
                        <label><input type="radio" name="driver" value="file" ${isRedis ? '' : 'checked'}> Files</label>
                        <label><input type="radio" name="driver" value="redis" ${isRedis ? 'checked' : ''}> Redis</label></div>
                    <div data-redis ${isRedis ? '' : 'hidden'}>
                        <div class="cols-2 tight"><div class="field"><label for="r-host">Host</label><input id="r-host" name="host" value="${redis.host}"></div>
                        <div class="field"><label for="r-port">Port</label><input id="r-port" name="port" type="number" value="${redis.port}"></div></div>
                        <div class="cols-2 tight"><div class="field"><label for="r-pass">Password</label><input id="r-pass" name="password" type="password" value="${redis.password}" autocomplete="new-password"></div>
                        <div class="field"><label for="r-db">Database (0–15)</label><input id="r-db" name="database" type="number" min="0" max="15" value="${redis.database}"></div></div>
                        <div class="field"><label for="r-prefix">Key prefix</label><input id="r-prefix" name="prefix" value="${redis.prefix}"><small class="help">Use a different prefix for each site sharing one Redis server.</small></div>
                        <p class="muted small">Client: ${c.redis_client}. The connection is tested before anything is saved.</p></div>
                    <div class="row-actions"><button class="btn" type="submit">Save</button></div></form>` : ''}
            </div>`.value;
        const form = body.querySelector<HTMLFormElement>('[data-driver]');
        if (!form) return;
        const driver = (): string => (form.querySelector<HTMLInputElement>('[name=driver]:checked')?.value || 'file');
        form.addEventListener('change', () => { $(form, '[data-redis]').hidden = driver() !== 'redis'; });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = $<HTMLButtonElement>(form, '[type=submit]'); btn.disabled = true; btn.textContent = 'Testing…';
            const v = Object.fromEntries(new FormData(form));
            try { c = await api<CacheStatus>('/system/cache', { method: 'PUT', body: v }); toast(c.message || 'Saved'); draw(); } catch (err) { showError(err, form); btn.disabled = false; btn.textContent = 'Save'; }
        });
    };
    async function load(): Promise<void> { try { c = await api<CacheStatus>('/system/cache'); draw(); } catch (err) { showError(err); } }
    body.addEventListener('click', async (e) => {
        const b = target(e).closest<HTMLButtonElement>('[data-warm], [data-clear]');
        if (!b) return;
        b.disabled = true;
        try {
            toast((await api(b.dataset.warm !== undefined ? '/system/cache/warm' : '/system/cache/clear', { method: 'POST' })).message);
            load();
        } catch (err) { showError(err); b.disabled = false; }
    });
    load();
}

async function updates(body: HTMLElement): Promise<void> {
    if (!can('manage_updates')) { body.innerHTML = '<div class="empty">Only admins can manage updates.</div>'; return; }
    let s: UpdateStatus;
    const draw = (): void => {
        const latest = s.latest || { version: '' };
        const reqs = Object.entries(s.requirements);
        body.innerHTML = html`
            <section class="panel update-card ${s.available ? 'available' : ''}">
                <div>
                    <p class="muted small">Installed version</p>
                    <p class="version-big">${s.current}</p>
                    <p>${s.available ? html`<strong>Version ${latest.version} is available.</strong>` : 'You are running the latest version.'}
                       <br><small class="muted">Last checked ${s.last_check ? timeAgo(new Date(s.last_check * 1000).toISOString()) : 'never'} · source github.com/${s.repo} · mode: <strong>${s.mode}</strong>
                       (<a href="/dashboard/settings/advanced" data-nav>change</a>)</small></p>
                </div>
                <div class="row-actions">
                    <button class="btn ghost" data-check>Check now</button>
                    ${s.installable ? html`<button class="btn" data-install>${icon('download', 16)} Update to ${latest.version}</button>` : ''}
                    ${s.available && !s.installable ? html`<a class="btn ghost" href="${latest.html_url}" target="_blank" rel="noopener">View release</a>` : ''}
                </div>
            </section>
            ${s.available && latest.notes ? html`<section class="panel"><h3>What's new in ${latest.version}</h3><pre class="notes">${latest.notes}</pre></section>` : ''}
            ${s.available && !s.installable ? html`<div class="callout">This release has no installable package (a <code>penrook-*.zip</code> asset). Download it from GitHub and upload the files, or wait for the maintainers to attach one.</div>` : ''}
            ${s.last_result ? html`<div class="callout ${s.last_result.ok ? '' : 'error'}">Last update ${s.last_result.ok ? html`went from ${s.last_result.from} to ${s.last_result.to}` : html`failed: ${s.last_result.error}`} · ${fmtDate(new Date(s.last_result.at * 1000).toISOString(), true)}</div>` : ''}
            <section class="panel"><h3>Requirements for one-click updates</h3><ul class="checklist">${reqs.map(([k, ok]) => html`<li class="${ok ? 'ok' : 'bad'}">${raw(icon(ok ? 'check' : 'cross', 16))} ${k}</li>`)}</ul></section>
            <section class="panel"><h3>Code backups</h3><p class="muted small">Taken automatically before each update. Your content, uploads and settings are never touched by updates.</p>
                ${s.backups.length ? html`<ul class="list">${s.backups.map((b) => html`<li><span>${b.name} <small class="muted">${bytes(b.size)} · ${fmtDate(new Date(b.created * 1000).toISOString(), true)}</small></span><button class="btn ghost small" data-rollback="${b.name}">Restore</button></li>`)}</ul>` : html`<p class="muted">No backups yet.</p>`}</section>`.value;
    };
    async function load(): Promise<void> { try { s = await api<UpdateStatus>('/updates'); draw(); } catch (err) { showError(err); } }
    body.addEventListener('click', async (e) => {
        const btn = target(e).closest<HTMLButtonElement>('button');
        try {
            if (btn?.matches('[data-check]')) { btn.disabled = true; s = await api<UpdateStatus>('/updates/check', { method: 'POST' }); toast(s.message || ''); draw(); }
            if (btn?.matches('[data-install]') && s.latest) {
                if (!(await confirmDialog(`Install version ${s.latest.version}? A backup of the current code is made first, and the site is restored automatically if anything fails.`, { title: 'Update Penrook', confirm: 'Update now' }))) return;
                btn.disabled = true; btn.textContent = 'Updating… do not close this page';
                const r = await api('/updates/install', { method: 'POST' });
                toast(r.message);
                setTimeout(() => location.reload(), 1500);
            }
            const rb = target(e).closest<HTMLElement>('[data-rollback]');
            if (rb && await confirmDialog(`Restore the code from ${rb.dataset.rollback}?`, { confirm: 'Restore', danger: true })) {
                const r = await api('/updates/rollback', { method: 'POST', body: { backup: rb.dataset.rollback } });
                toast(r.message); setTimeout(() => location.reload(), 1500);
            }
        } catch (err) { showError(err); load(); }
    });
    load();
}

async function health(body: HTMLElement): Promise<void> {
    try {
        const i = await api('/system');
        const diskUsed = i.disk.total ? Math.round((1 - i.disk.free / i.disk.total) * 100) : null;
        body.innerHTML = html`<div class="cols-2">
            <section class="panel"><h3>Server</h3><dl class="facts">
                <dt>Penrook</dt><dd>${i.app.version}</dd><dt>PHP</dt><dd>${i.php.version}</dd>
                <dt>Database</dt><dd>${i.database.server} · ${bytes(i.database.size)}</dd>
                <dt>Upload limit</dt><dd>${i.php.upload_max_filesize} per file · ${i.php.post_max_size} per request</dd>
                <dt>Memory limit</dt><dd>${i.php.memory_limit}</dd><dt>OPcache</dt><dd>${i.php.opcache ? 'enabled' : 'off (enable it for speed)'}</dd>
                <dt>Extensions</dt><dd>${i.php.extensions.join(', ')}</dd></dl></section>
            <section class="panel"><h3>Storage &amp; jobs</h3><dl class="facts">
                <dt>Disk</dt><dd>${i.disk.total ? html`${bytes(i.disk.free)} free of ${bytes(i.disk.total)} <div class="meter"><span style="width:${diskUsed}%"></span></div>` : 'unknown'}</dd>
                <dt>Mail queue</dt><dd>${num(i.mail_queue.pending)} waiting · ${num(i.mail_queue.sent)} sent · ${num(i.mail_queue.failed)} failed</dd>
                <dt>Background jobs</dt><dd>${i.cron.last_run ? 'last ran ' + timeAgo(new Date(i.cron.last_run * 1000).toISOString()) : 'not run yet'}</dd>
                <dt>Pending migrations</dt><dd>${i.database.pending_migrations.length ? i.database.pending_migrations.join(', ') : 'none'}</dd></dl></section></div>`.value;
    } catch (err) { showError(err); }
}

function tools(body: HTMLElement): void {
    body.innerHTML = `<div class="cols-2">
        <section class="panel"><h3>Cache</h3><p class="muted">Public pages are cached for speed. Clear it if something looks stale after editing theme files by hand.</p><button class="btn ghost" data-act="cache">Clear cache</button></section>
        <section class="panel"><h3>Background jobs</h3><p class="muted">Publish due posts and send queued emails right now.</p><button class="btn ghost" data-act="jobs">Run now</button></section>
        <section class="panel"><h3>Backup</h3><p class="muted">Download everything except media files as one JSON file: posts, pages, tags, users, subscribers and settings (SMTP password excluded).</p>
            <div class="row-actions"><button class="btn ghost" data-act="backup">Download content backup</button><button class="btn ghost" data-act="uploads">Download media (.zip)</button></div></section>
        <section class="panel"><h3>Restore</h3><p class="muted"><strong>Replaces all content</strong> with the backup. Make a fresh backup first.</p>
            <label class="btn ghost danger">Restore from backup…<input type="file" accept=".json,application/json" hidden data-restore></label></section>
        <section class="panel"><h3>Database</h3><p class="muted">Optimise to reclaim space and keep queries fast (safe to run any time; takes a few seconds on big sites). Run migrations to apply changes from an update that was uploaded by hand.</p>
            <div class="row-actions"><button class="btn ghost" data-act="optimize">Optimise database</button><button class="btn ghost" data-act="migrate">Run migrations</button></div></section>
        <section class="panel"><h3>Tags</h3><p class="muted">Remove tags that are no longer used by any post.</p><button class="btn ghost" data-act="tags">Clean up tags</button></section>
    </div>`;
    body.addEventListener('click', async (e) => {
        const b = target(e).closest<HTMLButtonElement>('[data-act]');
        if (!b) return;
        b.disabled = true;
        try {
            const act = b.dataset.act;
            if (act === 'cache') toast((await api('/system/cache/clear', { method: 'POST' })).message);
            if (act === 'jobs') toast((await api('/system/scheduler', { method: 'POST' })).message);
            if (act === 'optimize') toast((await api('/system/database/optimize', { method: 'POST' })).message);
            if (act === 'migrate') toast((await api('/system/migrate', { method: 'POST' })).message);
            if (act === 'tags') toast((await api('/tags/clean', { method: 'POST' })).message);
            if (act === 'backup') await download('/system/backup', 'penrook-backup.json');
            if (act === 'uploads') await download('/system/uploads.zip', 'penrook-uploads.zip');
        } catch (err) { showError(err); } finally { b.disabled = false; }
    });
    const restore = $<HTMLInputElement>(body, '[data-restore]');
    restore.addEventListener('change', async () => {
        const file = restore.files?.[0];
        restore.value = '';
        if (!file || !(await confirmDialog(`Replace ALL content with "${file.name}"? This cannot be undone.`, { title: 'Restore backup', confirm: 'Replace everything', danger: true }))) return;
        const fd = new FormData(); fd.append('backup', file); fd.append('confirm', '1');
        try { const r = await upload('/system/backup', fd); toast(r.message); setTimeout(() => location.reload(), 1500); } catch (err) { showError(err); }
    });
}

async function activity(body: HTMLElement): Promise<void> {
    let page = 1;
    interface Activity { created_at: string; user_name: string | null; action: string; subject: string; ip: string }
    async function load(): Promise<void> {
        try {
            const res = await api<PageMeta & { items: Activity[] }>('/activity', { query: { page } });
            body.innerHTML = `<div class="panel"><table class="table"><thead><tr><th>When</th><th>Who</th><th>What</th><th class="hide-sm">IP</th></tr></thead><tbody>${res.items.map((a) => html`<tr>
                <td class="nowrap" title="${fmtDate(a.created_at, true)}">${timeAgo(a.created_at)}</td><td>${a.user_name || '—'}</td>
                <td><code>${a.action}</code> ${a.subject}</td><td class="hide-sm">${a.ip}</td></tr>`.value).join('') || '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>'}</tbody></table><div data-pager></div></div>`;
            $(body, '[data-pager]').replaceChildren(pager(res, (p) => { page = p; load(); }));
        } catch (err) { showError(err); }
    }
    load();
}

export { esc };
