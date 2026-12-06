<div align="center">

<img src="images/brand/penrook-mark.svg" alt="Penrook" width="72" height="72">

# Penrook

**A themeable website platform for blogs, content sites, downloads, video, music and more: fast to run, pleasant to write in, easy to host.**

![PHP 8.1+](https://img.shields.io/badge/PHP-8.1%2B-777bb4?logo=php&logoColor=white)
![MySQL / MariaDB / PostgreSQL](https://img.shields.io/badge/database-MySQL%20%7C%20MariaDB%20%7C%20PostgreSQL-336791)
![Twig themes](https://img.shields.io/badge/themes-Twig-bacf29)
![TypeScript dashboard](https://img.shields.io/badge/dashboard-TypeScript-3178c6?logo=typescript&logoColor=white)
![Status: 2.0 in development](https://img.shields.io/badge/status-2.0%20in%20development-orange)

[Screenshots](#screenshots) · [Features](#features) · [Getting started](#getting-started) · [Documentation](#documentation) ·
[Roadmap](#roadmap) · [Contributing](#contributing)

</div>

---

Penrook is the 2.0 rewrite of **H-Blog-Manager-Script**. It runs on ordinary PHP hosting with MySQL, MariaDB or PostgreSQL,
installs from the browser, and upgrades a 1.x site in place, posts, pages, media and subscribers included. At setup you
choose what the site is for, and the theme presents everything.

> **Status:** Penrook 2.0 is in active development. There is no release package yet.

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
- **Rich embeds without plugins:** a link to a video or audio file becomes a player; a YouTube or Vimeo link on its own
  line becomes a responsive embed. Tables, task lists, footnotes and strikethrough are supported.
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

Fields are validated (numbers, dates, links, choices, lists, media and galleries), shown in themes, and available in the API.

### Features: what the site can do

Turn on what you need, at setup or later from the *Features* page. Each feature adds its own dashboard section and its own
pages on the site. Turning one off keeps everything you added.

- **Downloads:** apps, games or files with releases for each platform, changelogs, file sizes, checksums and download counts.
- **Coming next:** video libraries and series, music (artists, albums, tracks, player), image galleries, and live streaming.

### Themes

- **One folder per theme**, covering posts, pages and any of the features. Anything a theme leaves out is shown with the
  Default theme, so nothing breaks.
- **Four bundled themes:** Default (editorial, dark mode, supports every feature), Metro, Lumen and Journal.
- **Theme bundles:** a whole theme in one file, for importing, exporting and sharing.
- **Build a theme with AI:** download the theme kit from *Appearance*, give it to any AI assistant with a description of the
  look you want, and import the theme it returns. Every template is checked before installing.
- **1.x themes** are converted automatically.
- Live **preview** of any installed theme before activating it.

### Newsletter

Sign-up forms with spam protection, welcome emails, optional announcements of new posts, one-click unsubscribe links, CSV
import and export, a mail queue with retries, and test sends. Email goes through the server's mail function or any SMTP service.

### Media storage and delivery

- **Image optimisation on upload:** fixes phone photo rotation, removes hidden metadata such as GPS location, scales down
  oversized images and converts JPEG and PNG to WebP when that is smaller.
- **Store uploads** on the server or in the cloud. Settings are tested with a real upload before they are saved, and files
  uploaded earlier keep working when you switch.

  | Storage | Notes |
  |---|---|
  | This server | Default |
  | S3-compatible | AWS S3, Cloudflare R2, Google Cloud Storage, Backblaze B2, DigitalOcean Spaces, Wasabi, Akamai/Linode, Scaleway, Oracle Cloud, self-hosted MinIO, SeaweedFS or Garage. Presets fill in the details |
  | Cloudinary | Images served with automatic format and quality |
  | Bunny Storage | Storage zone plus pull zone |
  | Azure Blob Storage | Optional custom domain or CDN |

- **Deliver images** through a pull CDN (Cloudflare, BunnyCDN, KeyCDN, CloudFront and others), Cloudflare Image Resizing,
  Cloudinary, imgix or ImageKit. Links are rewritten on the public site and API only; your content is never changed.

### Performance

- **Full-page cache** in files or Redis (switchable from the dashboard, with automatic fallback to files if Redis is down).
- **Cache warm-up:** after any change, the most visited pages are re-rendered in the background.
- **Efficient revalidation** of cached pages, and database optimisation from the dashboard.

### How pages are shown

- **Classic:** Penrook renders every page with the active theme.
- **App-style:** the first page comes from the server (good for search engines); after that the browser renders pages
  itself with the same theme, so moving around the site feels instant.
- **Headless:** Penrook manages content and serves it through its API, while your own app (React, Vue, Svelte, Next.js and
  so on) renders the site. Sign-in and newsletter pages keep working.

### Administration

- A fast **single-page dashboard** with light and dark mode, keyboard shortcuts and unsaved-changes protection.
- **System tools:** health checks, activity log, background jobs, cache panel, full content backup and restore, media
  download as a zip.
- **One-click updates** with automatic backups and rollback.
- **Security:** protection against cross-site requests, rate limiting on sign-in and forms, strong password hashing,
  session management (sign out other devices), email-change confirmation codes, content cleaning for non-admin authors,
  and uploads that are checked and never executed.

### For developers

A read-only JSON API, plugins and hooks, a command-line tool, and an engine-neutral design so a future Node.js engine can
serve the same themes and database. See the [documentation](#documentation).

## Getting started

Penrook needs **PHP 8.1 or newer** and **MySQL, MariaDB or PostgreSQL**; shared hosting is fine. Put the files on your
server, open the site in a browser, and the installer walks you through the rest: database, what the site is for, a theme,
a few settings and your admin account.

Step-by-step instructions, web server examples and optional extras are in the [installation guide](docs/installation.md).

**Coming from H-Blog-Manager-Script 1.x?** Install Penrook on the same database: your posts, pages, media, tags and
subscribers are imported automatically, the old data is kept as a backup, and your 1.x themes can be converted.

## Documentation

| Guide | |
|---|---|
| [Installation](docs/installation.md) | Requirements, web server setup, installer, upgrading from 1.x |
| [Configuration](docs/configuration.md) | The config file, settings, rendering modes |
| [Features](docs/features.md) | Downloads and the other features, and how they work |
| [Themes](docs/themes.md) | Theme structure, checking and packing themes |
| [Theme kit](docs/penrook-theme-kit.md) | Every template, variable, form and route (also used by the AI theme builder) |
| [Public API](docs/api.md) | Endpoints for posts, pages, tags and feature items |
| [Plugins and hooks](docs/plugins.md) | Writing plugins, events and filters |
| [Command line](docs/cli.md) | Migrations, cache, users, themes and updates |
| [Development](docs/development.md) | Local setup, TypeScript, test services, tests, project layout |

## Roadmap

- **More features:** video, music, image galleries and live streaming, then a refreshed, plainer dashboard design.
- **Release packages** and a one-file web installer.
- **Node.js engine** serving the same themes and database; **MongoDB** support.
- **One-click server installer** for Windows, macOS and Linux.

## Contributing

Issues and pull requests are welcome. Read the [contributing guide](.github/CONTRIBUTING.md) to set up a development copy
and see what a good pull request looks like.

## Author

Made by **Moses Henen** · [github.com/dev-henen](https://github.com/dev-henen)

## License

Penrook is distributed under its own license. See [LICENSE](LICENSE).
