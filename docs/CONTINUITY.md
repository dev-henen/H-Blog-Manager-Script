# Penrook rewrite — continuity notes

Handoff for the next working session. Branch: `penrook-v2` (pushed to GitHub, `main` untouched).
Last updated: 2026-12-06 (site types, AI theme kit, efficiency tools 3a, storage/CDN 3b done).

## ▶ Where we stopped (start here)

Done and pushed this session: backlog 1 (site types), 2 (AI theme kit), 3a (image optimisation, cache warm-up,
ETag/304, DB optimise, cache panel), 3b (cloud storage drivers + CDN/image-service delivery). Working tree clean.

**Next: item 3.5, TypeScript for all JS**, then 3c (rendering modes), then items 4 onward. Plan for 3.5, agreed with the user:

1. Root `package.json` (private, devDependency `typescript`; scripts `build:ts`, `check:ts`). `node_modules/` is already gitignored.
   Node 26 and npm 11 are installed.
2. `git mv` sources (keeps history): `shared/dashboard/js/**/*.js` → `shared/dashboard/src/**/*.ts`;
   `shared/theme-runtime/{cookies,load-more,player}.js` → `shared/theme-runtime/src/*.ts`.
   (This was started and **reverted** at the stop so the dashboard keeps working: nothing compiles the .ts yet.)
3. `shared/dashboard/tsconfig.json`: rootDir `src`, outDir `js`, target/module ES2022, moduleResolution `bundler`
   (imports keep their `./ui.js` specifiers), `strict: true`, lib DOM + ES2022, `removeComments: false`; no bundler.
   `shared/theme-runtime/tsconfig.json`: rootDir `src`, outDir `.`, target ES2017, plain scripts (IIFEs, no modules).
4. Fix strict-mode errors properly (typed `api()` responses, a typed `$()`/querySelector helper instead of `!` everywhere,
   `declare global { interface Window { Chart: …; cookiesNotification: … } }`, a `Boot` type for the boot JSON).
5. Commit the compiled `.js` next to the sources so installs/one-click updates never need a build. `check:ts` = build, then
   `git diff --exit-code` on the output folders (later: run in CI).
6. `LegacyThemeConverter::copyRuntime()` must skip `src/` and `tsconfig.json` (it copies every file of shared/theme-runtime into
   each theme). `AssetController::dashboard` only serves whitelisted extensions, so `.ts` sources are never exposed.
7. Tests: `tests/ui-test.js` can become `tests/ui-test.ts` (Node 26 runs .ts directly via type stripping).
   Verify with `node tests/ui-test.js` (or .ts) on the affected pages only + `php -l` not needed (no PHP change except copyRuntime).
8. Default theme's `themes/default/js/theme.js` stays JS (themes are user/AI-editable files, no build step for themes).

**User preferences this session** (also in Claude's memory): finish an item, commit + push, update this file, move to the next
without stopping; run only the tests covering what changed (full suites only before big milestones); Node engine in TypeScript;
React/Vue/Svelte/Angular are not template engines (they can't use Twig) → `headless` mode instead (see 3c).

**Environment state at the stop:** dev server :8000 (MySQL `dynamic_blog`), fresh PostgreSQL install :8002
(`%TEMP%\penrook-fresh`, Recipes site, GD enabled, login admin@example.com / Penrook2026!), XAMPP MariaDB started manually,
Docker services incl. new `penrook-s3` (SeaweedFS :58333) and `penrook-azurite` (:50000). After a reboot see "Running locally".

**Gotchas found this session:** in the Bash tool, `\\` inside heredocs/inline scripts gets halved (PHP namespaces lost their
backslashes): use the Edit tool for code containing backslashes. `git checkout <file>` to undo an edit was blocked by a safety
check: edit the file back instead. MinIO no longer publishes Docker images (Docker Hub/quay): use SeaweedFS for S3 tests.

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

- `bash tests/api-test.sh` — ~84 end-to-end dashboard API checks incl. site types, AI kit, image optimisation, cache tools, storage (S3 round trip runs when the Docker S3 service is up) (env `B=` base URL, `EMAIL=`, `PW=`). Needs `php` on PATH (`export PATH=/c/xampp/php:$PATH`). Passes on MySQL and PostgreSQL.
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
   - 3b (done 2026-12-06): **media storage + delivery** (`engines/php/src/Services/Media/`). `Storage` interface; drivers
     `LocalStorage`, `S3Storage` (SigV4 via curl; presets in the dashboard for AWS, R2, GCS-HMAC, B2, Spaces, Wasabi, Linode,
     Scaleway, Oracle, other), `CloudinaryStorage` (signed Upload API; `sign()` verified against Cloudinary's documented example),
     `BunnyStorage`, `AzureBlobStorage` (Shared Key). `MediaStorage` picks the driver (`storage.driver`) and tests settings
     (upload → public read → delete) before a switch is saved; `media.storage` column (migration 000005) records each file's driver;
     cloud upload failure keeps the file local. `Delivery` rewrites `/uploads/` links in public HTML (View::finalize) and the public
     API: providers cdn, cloudflare, cloudinary (fetch), imgix, imagekit. Settings → "Storage & CDN" tab.
     Tested for real: S3 against **SeaweedFS** (MinIO no longer publishes Docker images) and Azure against **Azurite**, both in
     docker/compose.test.yml (+ docker/seaweedfs-s3.json, docker/s3-setup.sh); signatures rejected with wrong keys.
     **Not tested live (no accounts):** Cloudinary upload/destroy, Bunny Storage. Google Drive/Dropbox/OneDrive deliberately not
     offered for serving media (rate limits, hotlink blocking, expiring tokens): idea for later = backups to Drive/Dropbox.
   - 3.5 (user request 2026-12-06, do **before 3c**): **TypeScript for all JS.** Sources in TS, compiled by `tsc` (no bundler)
     to the same ES-module files the dashboard serves today; compiled JS committed so installs/updates need no build; a check
     that compiled output matches sources. Covers shared/dashboard/js and shared/theme-runtime (keep runtime output ES5-ish
     for themes), plus test scripts where sensible. The Node engine (later) is TS too.
   - 3c (user request 2026-12-06): **rendering mode**, chosen in the installer and Settings: `server` (classic Twig pages),
     `client` (client-side rendering like a React app, but with the theme's own Twig templates run by **Twig.js** in the browser:
     first load server-rendered for SEO, then navigation fetches the page's template name + context as JSON and renders it
     client-side; needs a context endpoint that returns {template, context} for a path), `headless` (no public theme; JSON API only
     for the owner's own React/Vue/Svelte/Angular app; optional redirect to that front-end URL, CORS origins).
     **Decision (user):** React/Svelte/Vue/Angular are NOT added as template engines: they can't consume Twig templates (own
     component formats + build step). Users who want them use `headless` mode.
     Installer also asks a few more settings (timezone, language, posts per page, newsletter, cookie notice).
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
