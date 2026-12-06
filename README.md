<div align="center">

<img src="images/brand/penrook-mark.svg" alt="Penrook" width="72" height="72">

# Penrook

**A themeable PHP CMS for blogs and content sites: fast to run, pleasant to write in, easy to host.**

![PHP 8.1+](https://img.shields.io/badge/PHP-8.1%2B-777bb4?logo=php&logoColor=white)
![MySQL / MariaDB / PostgreSQL](https://img.shields.io/badge/database-MySQL%20%7C%20MariaDB%20%7C%20PostgreSQL-336791)
![Twig themes](https://img.shields.io/badge/themes-Twig-bacf29)
![TypeScript dashboard](https://img.shields.io/badge/dashboard-TypeScript-3178c6?logo=typescript&logoColor=white)
![Status: 2.0 in development](https://img.shields.io/badge/status-2.0%20in%20development-orange)

[Features](#features) · [Screenshots](#screenshots) · [Install](#installation) · [Configure](#configuration) ·
[Themes](#themes) · [API](#public-json-api) · [CLI](#command-line) · [Develop](#development) · [Roadmap](#roadmap)

</div>

---

Penrook is the 2.0 rewrite of **H-Blog-Manager-Script**. It runs on ordinary PHP hosting with MySQL, MariaDB or PostgreSQL,
installs from the browser, and upgrades a 1.x site in place, posts, pages, media and subscribers included.

> **Status:** Penrook 2.0 is in active development on the `penrook-v2` branch (merged into `main` regularly).
> There is no release package yet: install from source as described below.

## Screenshots

| | |
|---|---|
| ![Public site, Default theme](docs/images/site-home.png) | ![A recipe with its structured details](docs/images/site-recipe.png) |
| **Default theme:** card grid, featured posts, dark mode | **Site types:** recipe details (times, servings, ingredients) |
| ![Dashboard overview](docs/images/dashboard-overview.png) | ![Markdown editor with live preview](docs/images/dashboard-editor.png) |
| **Dashboard:** key numbers, views chart, drafts | **Editor:** Markdown, live preview, recipe details panel |
| ![Site type picker](docs/images/dashboard-site-types.png) | ![Storage and CDN settings](docs/images/dashboard-storage.png) |
| **20 site types** with their own fields and labels | **Storage and CDN:** S3, R2, Cloudinary, Bunny, Azure and more |
| ![Themes and the AI theme builder](docs/images/dashboard-appearance.png) | ![Editor in dark mode](docs/images/dashboard-editor-dark.png) |
| **Appearance:** themes, previews, AI theme kit | **Dark mode** follows the system setting |

<sub>Screenshots show a demo "Recipes" site. The Metro theme: [docs/images/theme-metro.png](docs/images/theme-metro.png).</sub>

## Features

### Writing and content

- **Markdown editor** with a toolbar, keyboard shortcuts, split or full-screen live preview (rendered by the server, so it
  matches the published page), list continuation, and local autosave that offers to restore unsaved work.
- **Drag, drop or paste images** straight into a post; uploads show progress.
- **Rich embeds without plugins:** a link to an `.mp4` or `.mp3` file becomes a video or audio player; a YouTube or Vimeo
  link on its own line becomes a responsive embed. Tables, task lists, footnotes and strikethrough are supported.
- **Publishing:** drafts, scheduled posts, featured posts, tags, excerpts, custom URLs and meta descriptions, plus a preview
  link for drafts.
- **Pages** with drag-to-reorder menus.
- **Roles:** admin, editor and author, each with sensible permissions. Authors manage only their own posts and files.

### Site types

Pick what kind of site you are building and Penrook adds the right **structured fields** to every post, renames "posts" in the
dashboard (for example *Recipes* or *Listings*), suggests suitable themes and creates starter pages. Switching types never
deletes data.

| Site type | Example fields | Site type | Example fields |
|---|---|---|---|
| Blog | none (classic blog) | Personal site | none |
| Business | Industry, client, key result | Photography | Location, camera, lens, gallery |
| Changelog | Version, release type, download link | Podcast | Episode audio, number, season, guests |
| Courses | Course, lesson number, level, video | Portfolio | Client, year, role, live link, gallery |
| Documentation | Section, order, applies to version | Real estate | Price, status, bedrooms, floor area |
| Events | Starts, ends, venue, address, price | Recipes and food | Prep and cook time, servings, ingredients |
| Job board | Company, location, remote, salary | Restaurant and café | Price, course, dietary, available now |
| Magazine | Standfirst, section, sponsored | Reviews | Product, rating, price, pros, cons |
| News site | Dateline, source link, breaking news | Travel | Destination, best time, budget, map |
| Newsletter archive | Issue number, sent on | Non-profit | Campaign goal, raised so far, donate link |

Fields are validated (numbers, dates, URLs, choices, lists, media and galleries), shown in themes, and exposed in the API.
Site types are JSON files in `shared/site-types/`, and plugins can add more.

### Themes

- **Twig templates** with automatic fallback to the Default theme, so a theme only needs the files it changes.
- **Four bundled themes:** Default (editorial, dark mode), Metro, Lumen and Journal.
- **`.penrook` bundles:** a whole theme in one text file, for importing, exporting and sharing.
- **Build a theme with AI:** download the theme kit from *Appearance*, give it to any AI assistant with a description of the
  look you want, and import the `.penrook` file it returns. Every template is checked before installing.
- **1.x themes** (`.tpl`) are converted to Twig automatically.
- Live **preview** of any installed theme before activating it.

### Newsletter

Sign-up forms with spam protection, welcome emails, optional announcements of new posts, one-click unsubscribe links, CSV
import and export, a mail queue with retries, and test sends. Email goes through PHP `mail()` or any SMTP service.

### Media storage and delivery

- **Image optimisation on upload** (GD or Imagick): fixes phone photo rotation, removes hidden metadata such as GPS location,
  scales down oversized images and converts JPEG and PNG to WebP when that is smaller.
- **Store uploads** on the server or in the cloud. Settings are tested with a real upload before they are saved, and files
  uploaded earlier keep working when you switch.

  | Storage | Notes |
  |---|---|
  | This server | Default: the `uploads/` folder |
  | S3-compatible | AWS S3, Cloudflare R2, Google Cloud Storage (HMAC keys), Backblaze B2, DigitalOcean Spaces, Wasabi, Akamai/Linode, Scaleway, Oracle Cloud, self-hosted MinIO, SeaweedFS or Garage. Presets fill in the endpoint |
  | Cloudinary | Upload API; images served with automatic format and quality |
  | Bunny Storage | Storage zone plus pull zone |
  | Azure Blob Storage | Shared Key authentication; optional custom domain or CDN |

- **Deliver images** through a pull CDN (Cloudflare, BunnyCDN, KeyCDN, CloudFront and others), Cloudflare Image Resizing,
  Cloudinary (fetch), imgix or ImageKit. Links are rewritten on the public site and API only; your content is never changed.

### Performance

- **Full-page cache** in files or Redis (switchable from the dashboard, with automatic fallback to files if Redis is down).
- **Cache warm-up:** after any change, the home page, feed, menu pages and newest posts are re-rendered in the background.
- **ETag and 304 responses** for cached pages; settings compiled to PHP for OPcache.
- **Database optimisation** from the dashboard or the CLI.

### Rendering modes

- **Server** (default): Penrook renders pages with the active theme.
- **Headless:** Penrook manages content and serves it through the API, while your own app (React, Vue, Svelte, Next.js and
  so on) renders the site. Visitors are sent to the same path on your front end; sign-in and newsletter pages keep working.
  You can restrict which sites may call the API from a browser.
- **Client** (in progress): the browser renders the theme's own templates with Twig.js after the first, server-rendered page.

### Administration

- A fast **single-page dashboard** (TypeScript, no framework) with light and dark mode, keyboard shortcuts and
  unsaved-changes protection.
- **System tools:** health checks, activity log, background jobs, migrations, cache panel, full content backup and restore,
  media download as a zip.
- **One-click updates** from GitHub releases with automatic code backups and rollback.
- **Security:** CSRF protection, same-origin checks, rate limiting on sign-in and forms, bcrypt passwords, session
  management (sign out other devices), email-change confirmation codes, content sanitising for non-admin authors, and uploads
  checked by content type and never executed.

### For developers

- Read-only **JSON API** at `/api/v1` ([below](#public-json-api)).
- **Plugins and hooks** for routes, Twig, Markdown, content and lifecycle events ([below](#plugins-and-hooks)).
- **CLI** for migrations, cache, users, themes and updates ([below](#command-line)).
- An engine-neutral layout (`shared/`) so a future Node.js engine (TypeScript) can serve the same themes and database.

## Requirements

- **PHP 8.1 or newer** with `pdo_mysql` or `pdo_pgsql`, `mbstring` and `fileinfo`
- **MySQL/MariaDB or PostgreSQL** (tested with MariaDB 10.4 and PostgreSQL 16)
- **Optional:** `zip` (theme packages and updates), `gd` or `imagick` (image optimisation), `curl` (cloud storage),
  `redis` (faster Redis client; a pure-PHP client is bundled), a Redis server for caching

Shared hosting is fine. Without a real cron job, background work (scheduled posts, newsletters, update checks) runs while
people use the site.

## Installation

1. **Get the code** (release packages are coming; until then, from source):

   ```bash
   git clone https://github.com/dev-henen/penrook.git
   cd penrook/engines/php && composer install --no-dev && cd ../..
   ```

2. **Point your web server** at the project folder and make `config/`, `storage/` and `uploads/` writable by PHP.

   - **Apache:** the included `.htaccess` files route requests and keep private folders private (`mod_rewrite` needed).
   - **Nginx:** an example server block (adjust paths and the PHP-FPM socket):

     ```nginx
     server {
         listen 80;
         server_name example.com;
         root /var/www/penrook;
         index index.php;

         # Private folders and source files are never served.
         location ~ ^/(config|engines|shared|storage|docs|node_modules)(/|$) { return 403; }
         location ~ \.(twig|tpl|lock|sql|ini|env|md|penrook)$ { return 403; }
         # Uploaded files are data, never code.
         location ~ ^/uploads/.*\.(php\d?|phtml|phar)$ { return 403; }

         location / { try_files $uri /index.php$is_args$args; }

         location = /index.php {
             include fastcgi_params;
             fastcgi_param SCRIPT_FILENAME $document_root/index.php;
             fastcgi_pass unix:/run/php/php8.3-fpm.sock;
         }
     }
     ```

3. **Open the site in a browser.** The installer checks the server, asks for the database and your admin account, lets you
   choose a site type and a starting theme, then creates everything.

4. **Optional:** add a cron job for exact timing of scheduled posts and newsletters (the URL is shown in
   *Settings, Advanced*), or run `php engines/php/bin/penrook cron` every 5 minutes.

### Upgrading from H-Blog-Manager-Script 1.x

Install Penrook with the **same database**. The installer detects the 1.x tables, imports posts, pages, media, tags and
subscribers, and keeps the old tables as `legacy_*` backups. 1.x themes can be installed from *Appearance* and are converted
automatically. Copy your old uploaded files into the new `uploads/` folder.

## Configuration

- **`config/config.php`** is written by the installer: a PHP guard line followed by JSON with the database connection, app key
  and optional cache settings. Keep it private.

  ```json
  {
      "db": { "driver": "mysql", "host": "127.0.0.1", "port": 3306, "name": "penrook", "user": "penrook", "pass": "..." },
      "app": { "key": "...", "debug": false },
      "cache": { "driver": "redis", "redis": { "host": "127.0.0.1", "port": 6379, "database": 0, "prefix": "penrook:" } }
  }
  ```

- **Everything else** is set in the dashboard (*Settings* and *System*): site details, site type, social links, email and SMTP,
  SEO and custom code, media limits and image optimisation, storage and CDN, page cache, rendering mode, API access,
  maintenance mode and updates.

## Themes

```text
themes/my-theme/
├── theme.json          name, version, author, description, screenshot, site_types
├── templates/          home, post, page, search, tag, featured-posts, view-more-posts,
│   └── partials/       login, newsletters, 404, error (missing ones fall back to Default)
├── css/  js/  images/
└── runtime/            added automatically: cookie notice, infinite scroll, legacy video player
```

- **Template contract:** every template, variable, form and route is documented in
  [`docs/penrook-theme-kit.md`](docs/penrook-theme-kit.md) (the same file the AI theme kit is built from).
- **Check a theme:** `php engines/php/bin/penrook theme:lint themes/my-theme`
- **Package it:** `php engines/php/bin/penrook theme:pack themes/my-theme my-theme.penrook`
- Keep templates within the Twig.js-compatible subset listed in the theme kit, so they also work with client rendering.

## Public JSON API

Read-only access to published content (turn it off or restrict origins in *Settings, Advanced*):

| Endpoint | Returns |
|---|---|
| `GET /api/v1/site` | Site name, description, URL, language, menu, social links, site type and its fields |
| `GET /api/v1/posts` | Published posts. Query: `page`, `per_page` (max 50), `tag`, `q` (search), `featured`, `order` |
| `GET /api/v1/posts/{slug}` | One post with its HTML content and site-type `fields` |
| `GET /api/v1/pages` | Published pages |
| `GET /api/v1/pages/{slug}` | One page with its content |
| `GET /api/v1/tags` | Tags |

Also available: `/rss.xml`, `/sitemap.xml`, `/robots.txt`.

## Plugins and hooks

A plugin is a folder in `plugins/` with a `plugin.json` and a `plugin.php` that returns a function receiving the application.
Enable plugins in *Appearance*.

```php
<?php // plugins/hello/plugin.php
return function (App\Core\Application $app): void {
    $app->hooks()->on('post.published', function (array $post) use ($app) {
        // For example: call a webhook, post to a chat, rebuild a static mirror.
    });
    $app->hooks()->filter('post.content', fn (string $html) => $html . '<p>Thanks for reading!</p>');
};
```

| Events (`on`) | Filters (`filter`) |
|---|---|
| `post.saved`, `post.published`, `post.deleted`, `page.saved`, `media.uploaded`, `subscriber.added`, `scheduler.tick`, `routes.register`, `twig.theme`, `twig.core`, `markdown.environment` | `post.content`, `markdown.html`, `render.html`, `site_types` |

## Command line

```text
php engines/php/bin/penrook <command>

  serve [host:port]                 Run the local dev server (default 127.0.0.1:8000)
  migrate                           Apply database migrations
  cron                              Run background jobs (add to crontab every 5 min)
  cache:clear                       Clear page cache and compiled templates
  cache:warm                        Pre-render the home page, feed, menu pages and newest posts
  db:optimize                       Reclaim space and refresh database statistics
  user:create <email> [name] [role] Create a user with a temporary password
  user:password <email> [password]  Reset a user's password (signs them out everywhere)
  theme:convert <dir> <slug> [name] Convert a 1.x .tpl theme folder into themes/<slug>
  theme:pack <dir> [file]           Bundle a theme folder into a .penrook file
  theme:lint <dir>                  Check that a theme's templates compile
  update:check | update:install     Check for / install a release from GitHub
  version                           Show the installed version
```

## Development

```bash
php engines/php/bin/penrook serve                 # http://127.0.0.1:8000
npm install && npm run build:ts                    # compile the TypeScript (or: npm run watch:ts)
docker compose -f docker/compose.test.yml up -d    # test services (below)
```

- **TypeScript:** the dashboard (`shared/dashboard/src`) and theme runtime (`shared/theme-runtime/src`) are written in strict
  TypeScript and compiled with `tsc` into plain JavaScript that is committed, so running a site never needs Node. Edit the
  `.ts` files, run `npm run build:ts`, and commit both. `npm run check:ts` fails if the committed output is out of date.
- **Test services** (`docker/compose.test.yml`, on non-default ports so nothing clashes):

  | Service | Address |
  |---|---|
  | PostgreSQL 16 | `127.0.0.1:55432` (database, user and password `penrook`) |
  | MariaDB 11 | `127.0.0.1:53306` (database, user and password `penrook`) |
  | Redis 7 | `127.0.0.1:56379` |
  | S3 (SeaweedFS) | `http://127.0.0.1:58333`, key `penrook`, secret `penrook-secret`, bucket `penrook` |
  | Azure Blob (Azurite) | `http://127.0.0.1:50000/devstoreaccount1` |

- **Tests:** `bash tests/api-test.sh` drives the dashboard API end to end (env `B`, `EMAIL`, `PW`); `node tests/ui-test.ts`
  opens every dashboard screen in headless Chrome and fails on any console, page or network error.

### Project layout

```text
index.php                 entry point
engines/php/              PHP engine: src/ (App\ namespace), bin/penrook, database/migrations (1.x upgrade)
shared/                   engine-neutral: SQL migrations, core templates, dashboard (TS), theme runtime (TS), site types
themes/                   installed themes (default, metro, lumen, journal)
plugins/                  plugins
images/                   brand assets and placeholders
config/  storage/  uploads/   per-site data (not in git)
docker/  tests/  docs/
```

## Roadmap

- **Client rendering:** themes rendered in the browser with Twig.js after the first page (in progress).
- **Features you switch on:** downloads (apps and games), video, music, live streaming and image galleries as optional
  modules, managed from a *Features* page, plus a refreshed, plainer dashboard design with SVG icons throughout.
- **Release packages** and a one-file web installer.
- **Documentation** (`docs/`): installation, themes, plugins, API, upgrading.
- **Node.js engine** (TypeScript) serving the same themes and database; **MongoDB** support.

## Contributing

Issues and pull requests are welcome. Please keep changes focused, run `npm run check:ts` and the tests that cover your
change, and describe how you tested it.

## Author

Made by **Moses Henen** · [github.com/dev-henen](https://github.com/dev-henen)

## License

Penrook is distributed under its own license. See [LICENSE](LICENSE).
