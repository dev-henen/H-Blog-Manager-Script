# Penrook rewrite — continuity notes

Handoff for the next working session. Repo: **github.com/dev-henen/penrook** (renamed from H-Blog-Manager-Script on 2026-12-07; old URLs redirect). Work continues on branch `penrook-v2`; `main` was last fast-forwarded to it on 2026-12-07 at the user's request (after the features dashboard UI and docs split). Fast-forward `main` again **only when the user asks** (a push to main without a fresh request is blocked by the permission classifier).
Last updated: 2026-12-07 (3c rendering modes done: client renderer + installer questions).

## Where we stopped (start here)

Done and pushed: backlog 1 (site types), 2 (AI theme kit), 3a (image optimisation, cache warm-up, ETag/304, DB optimise,
cache panel), 3b (cloud storage + CDN delivery), **3.5 (TypeScript for all JS)**, repo rename, **full README** (with screenshots in
`docs/images/` from the :8002 demo install), **3c (all of it, below)**, and the **icons milestone** (below).

**Site types are gone (user, 2026-12-07): they are features.** "What the site is used for" is one concept: features,
several at once. `shared/features/*.json` holds Blog (`"kind": "posts"`, the posts system, on by default, can be turned
off) plus one feature per former site type (recipes /recipes, events, jobs, real-estate /listings, podcast,
portfolio /work, reviews, travel /trips, restaurant-menu /menu, courses, docs, changelog, case-studies, campaigns,
magazine /stories, news, newsletter-archive /issues; personal folded into Blog; photography became `images` /gallery)
and downloads. Features carry starter `pages` (created when turned on). Removed: SiteTypes service, shared/site-types,
settings picker + /site-types API, post fields (migration 000008 drops posts.fields; user said "just remove them"),
post-fields partial, `site.type`/`site_type` theme vars (now `site.features`, `site.blog`), theme.json `site_types`
(now `features`). Migration 000007 turns the old site type into its feature and keeps Blog on. Blog off: no /read,
/trends, /tag, /view-more-posts, RSS; home shows `feature_sections`; search adds `item_results`. Installer: "What will
the site do?" checkboxes (Blog ticked). Next: dedicated Default-theme templates for the converted features (they use
generic feature-index/feature-item now), then Video, Music, Streaming, then the redesign.

**README rule (user, 2026-12-07):** README.md is app information only: no code, commands or folder layouts. Developer
material goes in docs/ (installation, configuration, features, themes, api, plugins, cli, development) and
.github/CONTRIBUTING.md.

**Order from here:** 3d (see backlog 3d "Decisions (revised)" and "Progress"): installer step → Appearance theme support → Video, Music, Images, Streaming → dashboard redesign → items 4+.

### Features framework (3d, in progress)

- Table `feature_items` (migration 000006): collection ("downloads.releases"), parent_id, title, slug (unique per
  collection), status draft|published, content_md/content, image, fields JSON, sort_order, counter, published_at.
- `Support/Fields`: field definitions + validation shared with site types (adds `relation` → item of another collection;
  `parent: true` mirrors it into parent_id). SiteTypes now delegates to it.
- `Services/Features/FeatureManager` (definitions, `features.enabled`, routes, nav links, export, delete content),
  `FeatureItems` (list/save/delete/present/children/parent/bump; HTML sanitised by role), `Builtin/Downloads.php`
  (`/downloads/{app}/get/{id}` counted redirect; size + SHA-256 for uploaded files).
- Public: `Site/FeatureController` (`<route>` → templates.index with items+pagination; `<route>/{slug}` → templates.item
  with item, children by collection id, parent); theme var `feature_links`; sitemap; `/api/v1/items/{collection}[/{slug}]`.
- Dashboard API (`Admin/FeaturesController`): GET /features, POST /features/{id} {enabled}, GET /features/{id}/export,
  DELETE /features/{id} (content), /items/{collection}[...] CRUD + /options; abilities manage_features, edit_feature_items;
  boot.features. Hooks: `features`, `feature_item.content`, `feature_item.saved`, `feature_item.deleted`.
- Default theme: `downloads/index.twig`, `downloads/item.twig`, generic `feature-index.twig`/`feature-item.twig`,
  `partials/item-fields.twig`, `partials/pf-icons.twig`, `css/features.css` (pf- classes, loaded when `collection` is set).

### Icons milestone (2026-12-07): no emojis, SVG icons only (standing user rule)

- User rule: **never use emojis (or Unicode symbols as icons) anywhere in the project; SVG icons only.**
- `shared/dashboard/src/icons.ts`: the dashboard icon set (hand-drawn 24×24 outline SVGs, no third-party licence) and `icon(name,
  size)`; `app.ts` re-exports `icon`. Covers navigation, actions (close, check, cross, chevrons, star/star-filled, clock, trash,
  sparkles, play, link, quote, lists, image, video, table, code, divider, maximize, upload, download, copy, arrow-right) and one
  icon per site type. CSS `.icon` rules at the end of `dashboard.css`. Inside `html```, wrap with `raw(icon(...))`.
- Site types: `"icon"` in `shared/site-types/*.json` (and `tests/gen-site-types.php`) is now an icon **name** (pen, building, history,
  graduation, book, calendar, briefcase, newspaper, megaphone, mail, heart, user, camera, mic, layers, home, utensils, coffee, star,
  plane). The theme kit documents it as a name. Installer dropdown shows names only.
- Replaced: editor toolbar symbols, modal close, pager arrows, featured stars, scheduled clock, view/external arrows, trash, system
  checklist marks, Appearance sparkle, installer checks (inline SVG) and celebration emoji, test-email emoji, button arrows,
  Markdown footnote back-link (`↑`). A scan found no pictographs left; remaining arrows are prose (e.g. "Settings → Email") and ©.
- Not yet converted (do in 3d): the converted 1.x themes (Metro, Lumen, Journal) still use **Font Awesome / Bootstrap icon fonts**;
  the user asked for SVG icons only, so replace those with inline SVG (Default theme already uses `partials/icons.twig`).
- Also fixed this session: Journal showed a hard-coded third-party "diaspocc" logo (now site logo/name); Metro/Lumen had dead share
  buttons (removed) and a Share button with no handler (now uses the share sheet or copies the link). Journal's hero is a stock
  photo of a person: consider replacing it during 3d.

**3c done (rendering modes), 2026-12-07.** `site.render_mode` = server | client | headless (installer + Settings → Advanced).
- Context endpoint: request header `X-Penrook-Render: context` → JSON `{template, status, theme_version, context}` for every
  themed page incl. 404/error (Application::errorResponse lets it through even with `Accept: application/json`); media URLs
  CDN-rewritten like the HTML; page cache keys it separately; `Vary: X-Penrook-Render`.
- Headless: themed pages redirect to `site.frontend_url` + path, or core `headless.twig`; login/reset/newsletter stay themed.
  `api.cors_origins` for the public API.
- **Client mode** (`shared/client/`): `src/penrook-client.ts` (own tsconfig, ES2020 plain script, in `build:ts`/`check:ts`) +
  `vendor/twig.min.js` (Twig.js 3.0.0, BSD-2, licence next to it; `twig` is a devDependency only to refresh the copy).
  View::finalize injects `<script id="penrook-client" type="application/json">` config (theme, version, templates URL, site
  URL, timezone, date format, whitelisted public settings `View::CLIENT_SETTINGS`) + both scripts, except with `?preview_theme`.
  Routes: `GET /_penrook/templates?v=<themeVersion>` (client mode only; all theme templates incl. default fallbacks; ETag;
  immutable when v matches) and `GET /_penrook/client/{js,vendor}/*` (AssetController::client).
  `View::themeVersion()` = hash of Penrook version + theme + template names/mtimes/sizes; a context answer with another
  version makes the router do a full load.
  Router: same-origin links + GET forms (skips /dashboard /login /logout /reset-password /api /uploads /themes /images /_penrook
  /preview /subscribe /cron /feed /rss.xml /sitemap /robots.txt, file extensions, target/download/rel=external/data-no-client),
  fetches context + templates, renders with Twig.js (each template registered once by name, autoescape on), syncs title/meta/
  canonical/OG/ld+json/new stylesheets/lang, swaps body, re-creates scripts (external ones once per visit, inline every time),
  history + scroll restore (manual), focuses `main`, fires `penrook:load` (also on the first page, after new external scripts
  load), `<html class="penrook-navigating" aria-busy>` while loading, full-page fallback + console.warn on any error.
  Twig.js extensions mirror View::makeEnv: excerpt, short_number, bytes, date (PHP format chars, **site time zone**, zone-less
  `date`/`datetime` field values treated as site-local), asset, url, setting, csrf_token (from a meta tag, else '').
- Runtime scripts and bundled themes made re-render safe (delegated listeners / `penrook:load`); theme kit section 7 documents
  the rules ("App-style rendering"). Fixed on the way: Lumen/Metro relative `read/` links (broke on nested pages), Journal/Metro
  player stylesheet paths, Metro dead hero preload, dead `colors.css` import in player.css, converted themes now use
  `site.language` for `<html lang>`; LegacyThemeConverter does both fixes for future 1.x conversions.
- Installer section "4 · Settings": render mode, time zone (preselected from the browser), language (from the browser),
  posts per page, newsletter, cookie notice; validated; applied on fresh installs and 1.x upgrades.
- Tests: `node tests/client-render-test.ts` (Twig.js output == PHP output for 11 pages × 4 themes + helper unit checks) and
  `node tests/client-nav-test.ts` (headless Chrome: no-reload navigation, back/forward, search form, feed load-more, 404,
  /login full load, no errors). Both sign in, switch theme/mode, and restore them.
- Ideas not done: progress bar styling in the bundled themes; prefetch on hover; client mode for `?preview_theme`.

### TypeScript workflow (3.5, done 2026-12-07)

- Sources: `shared/dashboard/src/**/*.ts` → compiled to `shared/dashboard/js/` (ES2022 modules, one file per source, no bundler);
  `shared/theme-runtime/src/*.ts` → compiled next to it (`shared/theme-runtime/*.js`, plain ES2018 scripts). Both `strict: true`.
- **Edit the .ts, never the .js.** Then `npm run build:ts` (or `npm run watch:ts` for the dashboard) and commit sources + output.
  `npm run check:ts` rebuilds and fails if committed output differs (for CI later). `npm install` once for `typescript`.
- Shared types live in `src/ui.ts` (`Boot`, `SiteType`, `MediaItem`, `PageMeta`, `ViewContext`, `RenderView`) and
  `src/globals.d.ts` (Chart.js). Helpers: `$(root, sel)` (throws if missing), `field(form, name)`, `target(e)`.
  API responses are typed per call (`api<{ items: X[] }>(…)`; default `any` because shapes come from PHP).
- The runtime copies in `themes/*/runtime/` were refreshed from the compiled output; `copyRuntime()` skips `src/` and
  `tsconfig.json`; `AssetController` refuses to serve `src/` and `tsconfig.json`.
- `tests/ui-test.ts` (run `node tests/ui-test.ts`, Node 22.18+ strips types). Env `PUPPETEER` points at a puppeteer-core install.
  Root `package.json` has `"type": "module"`, so other .js test helpers must be ESM or `.cjs`.
- Strict mode found real bugs, now fixed: media drop reloaded even when nothing uploaded; clicking a media tile whose item was
  missing passed `undefined`; newsletter compose used the editor before it was guaranteed to exist; the tag input threw
  "node no longer a child" when Enter redrew it (change event fired mid-redraw).
- Themes' own JS (`themes/*/js/*.js`) stays plain JS: themes are user/AI-edited files with no build step.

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
- `node tests/ui-test.ts` — headless Chrome (puppeteer-core in `%TEMP%\penrook_icons\node_modules`):
  logs in, opens every dashboard section, fails on console/page/network errors, saves screenshots.
  Env: `B`, `OUT`, `EMAIL`, `PW`, `SCHEME=light|dark`, `PAGES`, `PUBLIC=0`. Submits login with Enter (theme login buttons differ).
- `node tests/client-render-test.ts` and `node tests/client-nav-test.ts` — client rendering mode (see 3c above).
- `php engines/php/bin/penrook theme:lint themes/<name>`; JS syntax: copy to .mjs and `node --check`.
- Copies of these scripts are in `tests/` (api-test.sh, ui-test.js, gen-site-types.php). ui-test.ts finds puppeteer-core via the `PUPPETEER` env var (default %TEMP%/penrook_icons/node_modules/puppeteer-core).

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
3. **Efficiency tools** — 3a, 3b, 3.5 and 3c done (2026-12-06/07). Next: 3d.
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
   - 3.5 (done 2026-12-07, see "TypeScript workflow" at the top): **TypeScript for all JS.** Sources in TS, compiled by `tsc` (no bundler)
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
     **Done 2026-12-07** (see "3c done" at the top).
3d. **Features (opt-in site modules) + dashboard redesign** (user request 2026-12-07, after 3c). User's words: people should be able
   to use Penrook for other kinds of sites, e.g. downloading apps or games, videos, music, streaming, images; each is a feature
   the admin enables; a **Features page** lists everything not enabled so they can enable it and start using it (or not);
   they can **add more features** or **remove some**.
   **Decisions (user, 2026-12-07, revised):** features are **part of Penrook itself** ("what the app can be used for"),
   chosen at setup and on a Features page; NOT plugins or separate folders. Definitions in `shared/features/<id>.json`
   (like site types), PHP logic in `engines/php/src/Services/Features/` (`Builtin/<Name>.php` for extras).
   **All templates live in themes**: a theme is one folder with templates for one or more features and lists them in
   theme.json `"features"`; the Default theme ships every feature's templates (example for theme builders). If the active
   theme lacks a feature's templates, the Default theme's are used (loader fallback) and Appearance warns. Plugins may
   add features via the `features` filter. Order: framework + built-ins (all five: Downloads, Video, Music, Images,
   Streaming) → dashboard redesign. **Turning a feature off keeps its data**; deleting content is a separate confirmed
   action with a JSON export offered first.
   **Progress:** framework done (see "Features framework" at the top), Downloads done (backend + Default templates);
   dashboard UI done (Features page `views/features.ts`, generic `views/items.ts` at /dashboard/f/<feature>/<collection>,
   shared `src/fields.ts`); next: installer step (choose features), theme.json `features` support in Appearance (warn when
   uncovered), add `feature_links` to Metro/Lumen/Journal menus, then Video, Music, Images, Streaming.
   Design notes:
   - A feature = a module with a manifest (id, name, icon, description, version, dashboard sections + nav entries, routes,
     theme templates with default-theme fallbacks, DB migrations, settings, abilities). Built-ins live in e.g. `features/<id>/`;
     extra ones install as packages (zip, like plugins/themes) and can be removed (disable keeps data; uninstall asks first).
     Setting `features.enabled`. Probably unify with the plugin system (a feature is a first-party plugin with a richer manifest).
   - Built-in features: **Downloads** (apps/games: versions, platforms, file size, checksum, changelog, download counter,
     storage via MediaStorage), **Video** (library, player, playlists/series), **Music** (tracks, albums, artists, audio
     player, playlists), **Streaming** (live streams from an HLS/RTMP-ingest URL or YouTube/Twitch embeds, schedule, status),
     **Images** (albums/galleries, lightbox, EXIF). Each gets dashboard screens, public pages in themes, API endpoints,
     and site-type pairing (e.g. podcast/photography types suggest features).
   - **Dashboard redesign** (same request): plain monochrome design, **no borders on cards, no gradients**, icons across the UI,
     **skeleton loading** everywhere data loads, light + dark mode. Rework `shared/dashboard/dashboard.css` and every view
     (e.g. the Appearance "AI box" gradient, card borders, theme-card shadows). Then recapture README screenshots
     (`docs/images/`, script in the session scratchpad: README screenshots came from the :8002 demo install).
4. **Repository bindings** in `Application::get()` (config-driven class map) so a Mongo implementation can be swapped in later.
5. **One-file installer** `penrook-install.php` (downloads latest GitHub release asset `penrook-*.zip`, extracts, redirects to /install)
   and **`.github/workflows/release.yml`** (on tag: `composer install --no-dev` in engines/php, zip everything incl. vendor, attach as release asset).
6. **docs/** folder: installation, upgrading from 1.x, configuration, dashboard, themes (creation guide), AI themes, site types,
   plugins & hooks, public API, dashboard API, engines/contract, updates & releases, security, CLI, development (docker), troubleshooting.
7. Example plugin `plugins/webhook-notify/` (plugin.php + plugin.json; listed in Updater MANAGED).
8. `engines/node/README.md` placeholder; `shared/contract/` (routes, JSON shapes, theme context, Markdown rules — referenced in Markdown.php).
9. ~~Repo rename + merge to main~~ **done 2026-12-07** (README rewritten for 2.0; repo description updated). Still open: CHANGELOG.md, fuller README once docs/ exist. The LICENSE files (root and themes/*/LICENSE) still name "H-Blog-Manager-Script": legal text, left for the user to decide. User asked to remove social links except their GitHub: none existed besides dead github.com/HenenTheProgrammer links in theme LICENSEs, now github.com/dev-henen.
10. Known gaps: `Request::isSameOrigin()` requires Origin/Referer on public POSTs (fine for browsers, note in docs);
    two images referenced by a 1.x sample post never existed in the repo (not a regression).

11. **Later, after everything else:** one-click server installer for Windows, macOS and Linux (several sites per machine as projects, server management app like Docker Desktop (.NET + Avalonia, Rust for heavy tasks), bundled PHP and Node,
    database downloaded during setup, Cloudflare Tunnel / ngrok, start-up service, manager app, custom domain). Plan and open
    questions: `docs/future/one-click-server-installer.md` (user request 2026-12-07).

## Gotchas learned

- Don't build PHP with `php -r '...'` containing `$vars` inside double-quoted PHP strings — bash/PHP interpolation mangled files twice. Use Write/Edit.
- PDO native prepares: a named placeholder can't be reused (use `:q1`, `:q2`).
- Windows paths: Git-bash `/tmp` ≠ PHP's; use `cygpath -m` for files passed to curl/PHP.
- `Response::file` + `readfile` is used for downloads; dashboard downloads go through `ui.js download()` to keep CSRF header.
