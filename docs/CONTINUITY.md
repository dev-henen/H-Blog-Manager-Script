# Penrook rewrite — continuity notes

Handoff for the next working session. Branch: `penrook-v2` (pushed to GitHub, `main` untouched).
Last updated: 2026-12-06.

## What Penrook is

A ground-up rewrite of H-Blog-Manager-Script 1.x into **Penrook 2.0**: a themeable PHP CMS with a
single-page dashboard, Markdown editor, JSON API, one-click updates, PostgreSQL/MySQL support,
Redis cache, and an in-place upgrade path from 1.x databases.

## Layout

```
index.php                 PHP entry (3 lines → engines/php/bootstrap.php)
.htaccess                 Apache rules (deny private folders, route to index.php)
engines/php/              PHP engine: src/ (App\ namespace), vendor/, composer.json,
                          bin/penrook (CLI), server.php (dev router), database/migrations/*.php (1.x upgrade, MySQL only)
engines/node/             (planned) Node engine — not started
shared/                   runtime-neutral contract used by every engine
  database/migrations/{mysql,pgsql}/*.sql   schema
  templates/              core Twig: installer, dashboard shell, maintenance, email, reset password
  dashboard/              dashboard SPA (vanilla ES modules, no build) + Chart.js; served at /dashboard/assets/*
  theme-runtime/          player.js, cookies.js, load-more.js, Font Awesome — copied into each theme's runtime/
  site-types/*.json       20 site-type definitions (NOT wired in yet — see backlog)
themes/                   default (hand-written Twig), metro, lumen, journal (converted from 1.x zips)
images/                   placeholder.svg, brand/ (logo, SVG mark, icons, webmanifest)
plugins/                  empty (example plugin planned)
config/config.php         per-install; JSON behind a PHP guard line (gitignored)
storage/                  cache, logs, sessions, backups (gitignored)
uploads/                  user media (gitignored except .htaccess)
docker/compose.test.yml   PostgreSQL 16 :55432, MariaDB 11 :53306, Redis 7 :56379 (user/pass/db = penrook)
```

## Running locally

- XAMPP MariaDB (root, no password) holds `dynamic_blog`, upgraded from 1.x data. Backup of the original
  1.x DB: `%TEMP%\claude\s\312469779659\scratchpad\dynamic_blog-legacy-backup.sql`.
- Dev server: `C:/xampp/php/php.exe -S 127.0.0.1:8000 -t . engines/php/server.php` (or `php engines/php/bin/penrook serve`).
- Admin login: `admin@webmaster.com` / `Penrook2026!`
- PostgreSQL copy of the site: `%TEMP%\penrook-pg`, served on :8001 with
  `php -d extension=pdo_pgsql -d extension=gd -S 127.0.0.1:8001 -t <dir> <dir>/engines/php/server.php`;
  its config uses the Docker Postgres + Redis (prefix `penrook-pg:`).
- XAMPP's php.ini has pdo_pgsql and gd **disabled**; enable per-run with `-d extension=...` (don't edit the user's php.ini).
- Docker Desktop: `%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe`. **Never remove** Penrook test
  containers/images/volumes (user reuses them). Other projects' containers (`through-life-server-*`) exist: leave them alone.

## Tests (all passing at last run)

- `bash <scratchpad>/api-test.sh` — 49 end-to-end dashboard API checks (env `B=` for base URL). Passes on MySQL, PostgreSQL, PostgreSQL+Redis.
- `node <scratchpad>/ui-test.js` — headless Chrome (puppeteer-core in `%TEMP%\penrook_icons\node_modules`):
  logs in, opens every dashboard section, fails on console/page/network errors, saves screenshots.
  Env: `B`, `OUT`, `SCHEME=light|dark`, `PAGES`, `PUBLIC=0`.
- `php engines/php/bin/penrook theme:lint themes/<name>`; JS syntax: copy to .mjs and `node --check`.
- Copies of these scripts are in `tests/` (api-test.sh, ui-test.js, gen-site-types.php). ui-test.js expects puppeteer-core: `npm i puppeteer-core` and adjust its require path.

## Decisions already made by the user

- Name **Penrook**; rename GitHub repo `dev-henen/H-Blog-Manager-Script` → `dev-henen/penrook` with `gh repo rename`
  at the end, then update the git remote (user approved me doing it). `Updater::DEFAULT_REPO` already says `dev-henen/penrook`.
- Twig templates (replacing .tpl); `.penrook` single-file theme bundles; AI theme kit.
- Own Markdown editor (no Jodit/medium-editor). Content stored as `content_md` + rendered `content`.
- Engines architecture; Node engine is a **later milestone** — keep themes to Twig.js-compatible features, logic behind the API.
- PostgreSQL + Redis now; **MongoDB later** (add repository bindings so it can slot in).
- Logo colours: navy `#0d1426`, blue `#3a6ff0`/`#4a8dff`, cyan `#16d8f5`.
- Commits: no `Co-Authored-By` lines. Commit milestones often and push.
- No root `assets/` or `admin/` folders; theme assets live in themes; project images in `images/`.

## Backlog (in rough priority order)

1. **Site types (data done, wiring not started)**
   - Migration `2026_01_01_000004_add_post_fields.sql` for mysql (`ALTER TABLE posts ADD COLUMN fields MEDIUMTEXT NULL`) and pgsql (`TEXT`).
   - `Services/SiteTypes`: list/get/current (`site.type` setting, default `blog`), validate fields by type
     (text, textarea, number(min/max), url, date, datetime, select(options), list, bool, media, gallery), `apply()` creates missing pages.
   - `PostService::save` accepts `fields`; `Presenter::post` exposes `fields`; site/theme context gets `site.type` and `site_type`.
   - Dashboard: boot payload includes current type; post editor sidebar "Details" panel renders the fields; Settings → General site-type picker; Appearance filters/labels themes by `site_types`.
   - Installer: site-type picker + starting theme picker (Default preselected).
   - Use the type's labels (e.g. "Recipes") in the dashboard nav/buttons.
2. **AI theme kit**: write `docs/penrook-theme-kit.md` (endpoint `/dashboard/api/themes/ai-kit` returns 500 until it exists).
   Placeholders `{{SITE_NAME}}`, `{{VERSION}}`, `{{DEFAULT_THEME_BUNDLE}}`. Include the full template contract, site-type fields, `.penrook` format rules, Twig.js-safe subset.
3. **Efficiency tools**: image optimisation on upload (GD/Imagick optional — XAMPP lacks GD by default; resize + WebP), cache warm-up after flush,
   DB optimise (`Dialect::optimizeSql` exists, needs endpoint + button), CDN URL rewrite setting for /uploads, ETag/304 for cached public pages,
   System → Cache panel (driver, `Cache::stats()`, switch driver = rewrite config via `Application::writeConfig`).
4. **Repository bindings** in `Application::get()` (config-driven class map) so a Mongo implementation can be swapped in later.
5. **One-file installer** `penrook-install.php` (downloads latest GitHub release asset `penrook-*.zip`, extracts, redirects to /install)
   and **`.github/workflows/release.yml`** (on tag: `composer install --no-dev` in engines/php, zip everything incl. vendor, attach as release asset).
6. **docs/** folder: installation, upgrading from 1.x, configuration, dashboard, themes (creation guide), AI themes, site types,
   plugins & hooks, public API, dashboard API, engines/contract, updates & releases, security, CLI, development (docker), troubleshooting.
7. Example plugin `plugins/webhook-notify/` (plugin.php + plugin.json; listed in Updater MANAGED).
8. `engines/node/README.md` placeholder; `shared/contract/` (routes, JSON shapes, theme context, Markdown rules — referenced in Markdown.php).
9. README rewrite + CHANGELOG.md; then `gh repo rename penrook`, `git remote set-url`, open PR `penrook-v2` → `main` (no attribution line).
10. Known gaps: `Request::isSameOrigin()` requires Origin/Referer on public POSTs (fine for browsers, note in docs);
    two images referenced by a 1.x sample post never existed in the repo (not a regression).

## Gotchas learned

- Don't build PHP with `php -r '...'` containing `$vars` inside double-quoted PHP strings — bash/PHP interpolation mangled files twice. Use Write/Edit.
- PDO native prepares: a named placeholder can't be reused (use `:q1`, `:q2`).
- Windows paths: Git-bash `/tmp` ≠ PHP's; use `cygpath -m` for files passed to curl/PHP.
- `Response::file` + `readfile` is used for downloads; dashboard downloads go through `ui.js download()` to keep CSRF header.
