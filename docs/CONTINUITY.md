# Penrook rewrite — continuity notes

Handoff for the next working session. Branch: `penrook-v2` (pushed to GitHub, `main` untouched).
Last updated: 2026-12-06 (site types + AI theme kit done).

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

- `bash tests/api-test.sh` — 73 end-to-end dashboard API checks incl. site types, AI kit, image optimisation, cache tools (env `B=` base URL, `EMAIL=`, `PW=`). Needs `php` on PATH (`export PATH=/c/xampp/php:$PATH`). Passes on MySQL and PostgreSQL.
- `node tests/ui-test.js` — headless Chrome (puppeteer-core in `%TEMP%\penrook_icons\node_modules`):
  logs in, opens every dashboard section, fails on console/page/network errors, saves screenshots.
  Env: `B`, `OUT`, `EMAIL`, `PW`, `SCHEME=light|dark`, `PAGES`, `PUBLIC=0`. Submits login with Enter (theme login buttons differ).
- `php engines/php/bin/penrook theme:lint themes/<name>`; JS syntax: copy to .mjs and `node --check`.
- Copies of these scripts are in `tests/` (api-test.sh, ui-test.js, gen-site-types.php). ui-test.js expects puppeteer-core: `npm i puppeteer-core` and adjust its require path.

- Fresh-install test copy: `%TEMP%penrook-fresh` (installed via the web installer as a **Recipes** site, Lumen theme) on :8002 with
  pdo_pgsql, DB `penrook_fresh` in Docker Postgres, login `admin@example.com` / `Penrook2026!`. Re-sync code with `cp -r` before testing.
- After a reboot: start XAMPP MariaDB (`C:/xampp/mysql/bin/mysqld.exe --defaults-file=C:/xampp/mysql/bin/my.ini --standalone`),
  Docker Desktop, then `docker compose -f docker/compose.test.yml up -d`, then the dev server(s).

## Site types (how they work)

- Definitions: `shared/site-types/*.json` (20). Loaded and normalised by `Services/SiteTypes`; plugins can change them with the `site_types` filter.
  Active type = setting `site.type` (default `blog`). Field types: text, textarea, number(min/max), url, date, datetime (site-local `YYYY-MM-DDTHH:MM`),
  select(options), list, bool, media(accept image|video|audio|any), gallery. `required` is enforced except on drafts.
- Storage: `posts.fields` JSON (migration 000004). On save, values for the active type's keys are replaced; keys from other types are **kept**
  so switching types never loses data. Empty values are dropped.
- Exposed as: `post.fields` (Presenter, array in Twig, `{}` object in the public API), `site.type` + `site_type` (labels, fields) in theme
  context, `type` in `/api/v1/site`, `boot.site_type` in the dashboard.
- Dashboard: nav/headers/buttons use the type's labels; editor sidebar "<Label> details" panel (inputs named `fields.<key>` so 422 errors land
  next to them); Settings → General picker (`GET /site-types`, `POST /site-types/apply {type, create_pages}`, then reloads);
  Appearance sorts themes suited to the type first with a badge.
- Installer: "What kind of site?" + "Starting theme" selects; starter pages come from the type (+ Privacy Policy).
- Themes: `themes/default/templates/partials/post-fields.twig` renders the details (Twig.js-safe); included by all four bundled themes
  (others fall back to it via the default theme path). CSS appended to each theme's stylesheet.
- Not done / ideas: type-specific listing pages (e.g. upcoming events sorted by `starts_at`), filtering posts by field in the API,
  JSON-LD (Recipe, Event, JobPosting) from fields.

## Decisions already made by the user

- Name **Penrook**; rename GitHub repo `dev-henen/H-Blog-Manager-Script` → `dev-henen/penrook` with `gh repo rename`
  at the end, then update the git remote (user approved me doing it). `Updater::DEFAULT_REPO` already says `dev-henen/penrook`.
- Twig templates (replacing .tpl); `.penrook` single-file theme bundles; AI theme kit.
- Own Markdown editor (no Jodit/medium-editor). Content stored as `content_md` + rendered `content`.
- Engines architecture; Node engine is a **later milestone** and must be written in **TypeScript** — keep themes to Twig.js-compatible features, logic behind the API.
- PostgreSQL + Redis now; **MongoDB later** (add repository bindings so it can slot in).
- Logo colours: navy `#0d1426`, blue `#3a6ff0`/`#4a8dff`, cyan `#16d8f5`.
- Commits: no `Co-Authored-By` lines. Commit milestones often and push.
- No root `assets/` or `admin/` folders; theme assets live in themes; project images in `images/`.

## Backlog (in rough priority order)

1. ~~Site types~~ **done 2026-12-06** — see "Site types (how they work)" above. 
2. ~~AI theme kit~~ **done 2026-12-06**: `docs/penrook-theme-kit.md`, served by `/dashboard/api/themes/ai-kit` with placeholders
   `{{SITE_NAME}}`, `{{VERSION}}`, `{{SITE_TYPE}}`, `{{SITE_TYPE_FIELDS}}` (table of the active type's fields), `{{SITE_TYPES}}`,
   `{{DEFAULT_THEME_BUNDLE}}` (Default theme packed **without** `runtime/`, ~64 KB kit in total). It is the de-facto theme contract
   (templates + variables, routes/forms, runtime scripts, site-type fields, Twig.js-safe subset): keep it in sync when the context changes.
   Install now strips `bundled` from uploaded theme.json and copies `shared/theme-runtime` into every installed theme's `runtime/`.
   Still open: `themes/<slug>/runtime` copies go stale after a Penrook update (refresh them in the Updater); `docs/themes.md` referenced in
   Appearance doesn't exist yet (item 6). **Next: item 3.**
3. **Efficiency tools** — 3a done 2026-12-06, 3b in progress.
   - 3a (done): `Services/ImageOptimizer` (GD or Imagick; EXIF rotate, strip metadata, resize to `media.max_width`, WebP when smaller;
     settings `media.optimize|max_width|quality|webp`, shown in Settings → Content & media). `Services/CacheWarmer`: `Cache::flush()`
     touches `storage/cache/warm.pending`; warmed after the response on FPM, by Scheduler::tick, `penrook cache:warm`, System → Cache button;
     renders each path in a fresh `Application` (anonymous bot UA, host from `site.url` or `storage/cache/site-origin` saved by the dashboard).
     Plugins are now `require`d once per process (boot closures cached) so extra Application instances are safe. ETag + 304 on cached
     pages (`SiteController::cached`). `Services/Maintenance`: DB optimise (System → Tools, `penrook db:optimize`) and cache driver
     switch (System → Cache tab, tests Redis before writing config).
   - 3b (user request 2026-12-06): **media storage + delivery providers** so people can use cloud storage, CDNs and image APIs.
     Storage drivers: local (default), S3-compatible (AWS S3, Cloudflare R2, Backblaze B2, DO Spaces, Wasabi, MinIO; SigV4 via curl, no SDK),
     Cloudinary (upload API). Delivery/URL providers: none, pull CDN base URL, Cloudinary (fetch or uploaded), imgix, ImageKit,
     Cloudflare Image Resizing. Test S3 against a MinIO service added to docker/compose.test.yml.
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
