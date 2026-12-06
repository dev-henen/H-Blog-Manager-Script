# Penrook

Penrook is a themeable PHP content management system for blogs and content sites. It is the 2.0 rewrite of
H-Blog-Manager-Script, and upgrades a 1.x site in place.

> **Status:** Penrook 2.0 is in active development. There is no release package yet; install from source (below).

## Features

- **Dashboard:** a fast single-page dashboard for posts, pages, media, subscribers, users, themes, settings and system tools,
  with light and dark mode.
- **Writing:** a Markdown editor with live preview, drag-and-drop uploads, scheduling, tags, featured posts and SEO fields.
  Video and audio links become players; YouTube and Vimeo links become embeds.
- **Site types:** 20 ready-made types (blog, recipes, events, real estate, podcast, portfolio…) that add structured fields to
  posts and starter pages.
- **Themes:** Twig templates, single-file `.penrook` theme bundles, and a downloadable kit for building themes with an AI
  assistant. 1.x themes are converted automatically.
- **Newsletter:** sign-up forms, welcome emails, post announcements and a mail queue (PHP `mail()` or SMTP).
- **Performance:** full-page cache (files or Redis) with automatic warm-up, ETag/304 responses, image optimisation and WebP
  conversion on upload.
- **Media storage and delivery:** keep uploads on the server or in S3-compatible storage (AWS S3, Cloudflare R2, Google Cloud
  Storage, Backblaze B2, DigitalOcean Spaces, Wasabi…), Cloudinary, Bunny Storage or Azure Blob Storage; serve images through a
  CDN, Cloudflare Image Resizing, Cloudinary, imgix or ImageKit.
- **Databases:** MySQL/MariaDB or PostgreSQL.
- **Public JSON API** at `/api/v1`, RSS feed, sitemap, one-click updates from GitHub releases, roles and permissions.

## Requirements

- PHP 8.1 or newer with `pdo_mysql` or `pdo_pgsql`, `mbstring` and `fileinfo`
- MySQL/MariaDB or PostgreSQL (tested with MariaDB 10.4 and PostgreSQL 16)
- Optional: `zip` (themes and updates), `gd` or `imagick` (image optimisation), `curl` (cloud storage), `redis` (faster Redis
  client; a pure-PHP client is bundled)

## Install from source

```bash
git clone https://github.com/dev-henen/penrook.git
cd penrook/engines/php && composer install --no-dev && cd ../..
```

Point your web server's document root at the project folder (Apache uses the included `.htaccess`), make `config/`,
`storage/` and `uploads/` writable, then open the site in a browser: the installer at `/install` creates the database tables,
your admin account and the starting content.

**Upgrading from H-Blog-Manager-Script 1.x:** install Penrook with the same database. Posts, pages, media and subscribers are
imported, and the old tables are kept as `legacy_*` backups.

## Development

```bash
php engines/php/bin/penrook serve          # dev server on http://127.0.0.1:8000
php engines/php/bin/penrook help           # all CLI commands (migrations, cache, users, themes, updates)
npm install && npm run build:ts            # compile the dashboard TypeScript (shared/*/src → plain JS)
docker compose -f docker/compose.test.yml up -d   # PostgreSQL, MariaDB, Redis, S3 and Azure test services
```

The dashboard and theme runtime are written in TypeScript; the compiled JavaScript is committed, so running a site never needs
Node. Edit the `.ts` sources and run `npm run build:ts`.

## License

See [LICENSE](LICENSE).
