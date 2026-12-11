# Changelog

All notable changes to Penrook. Versions follow [Semantic Versioning](https://semver.org/).

## [2.0.1] - Unreleased

### Added

- `penrook install`: install without a browser, with the web installer's answers as JSON (used by Penrook Server).

### Fixed

- Behind a proxy or tunnel on the same machine (Caddy, nginx, cloudflared), links use https when the visitor does, and
  the visitor's own address is used for sign-in and form limits instead of the proxy's.
- The page cache keeps a separate copy per address (for example localhost and a domain), so links always point to the
  address the page was opened on.

## [2.0.0] - 2026-12-11

Penrook 2.0 is a complete rewrite of Penrook 1.x.

### Added

- **Features:** choose what the site is for (Blog, Recipes, Events, Jobs, Downloads, Images, Video, Music, Live
  streaming, Podcast, Portfolio, Courses, Documentation and more) and combine any of them. Each has its own dashboard
  section, public pages, starter pages and menu entry.
- **Page designer:** design pages visually (frames with column, row, grid or free layout, text with bold, italic and
  links, pictures, buttons, icons, video, and forms with an inbox of entries), with drag to arrange, resize handles,
  snapping, tablet and phone changes, built-in layouts and sections, saved sections linked into pages (change once, update everywhere), saved layouts, and pages
  either inside the theme or as a full canvas.
- **Markdown editor** with live preview, drag-and-drop and pasted images, autosave, media players and video embeds.
- **Themes:** four bundled themes (Default, Metro, Lumen, Journal), theme bundles for import and export, live
  preview, an AI theme kit, and automatic conversion of 1.x themes.
- **Menus:** choose header and footer links, add custom links, drag to reorder.
- **Newsletter** with welcome emails, post announcements, a mail queue with retries, CSV import and export.
- **Media:** image optimisation on upload, cloud storage (S3-compatible, Cloudinary, Bunny, Azure) and CDN or image
  service delivery.
- **Performance:** full-page cache in files or Redis, cache warm-up.
- **Rendering modes:** Classic, App-style (browser-rendered after the first page) and Headless (JSON API).
- **Public JSON API** for posts, pages, tags, feature items and site details.
- **Dashboard:** works like a desktop app (tabs, editing in its own tab, floating windows, right-click menus,
  resizable panes, command palette) with light and dark mode, roles (admin, editor, author), activity log, health checks,
  backup and restore, and one-click updates with rollback.
- **Security:** CSRF protection, rate limiting, bcrypt passwords, per-device sessions, email-change confirmation,
  content sanitising for non-admin authors.
- **Plugins** with hooks and filters, settings forms under *Appearance*, and a bundled *Webhook notify* plugin that
  sends a signed JSON request when a post or item is published or someone subscribes.
- **Installing:** a one-file installer (`penrook-install.php`) that downloads and verifies the latest release, and
  release packages (`penrook-<version>.zip`) that include everything needed to run.
- MySQL/MariaDB and PostgreSQL support.
- Command-line tool (`engines/php/bin/penrook`) for migrations, cache, users, themes and updates.

### Changed

- Upgrading from 1.x: install Penrook on the same database; posts, pages, media, tags and subscribers are imported
  and the old tables are kept as `legacy_*` backups. 1.x URLs keep working.
