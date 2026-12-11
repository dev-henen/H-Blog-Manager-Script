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

Penrook 2.0 is a complete rewrite of Penrook 1.x. It runs on ordinary PHP hosting with MySQL, MariaDB or PostgreSQL,
installs from the browser, and upgrades a 1.x site in place, posts, pages, media and subscribers included. At setup you
choose what the site is for, and the theme presents everything.

> **Status:** Penrook 2.0 is in active development. The first release has not been published yet.

## Screenshots

| | |
|---|---|
| ![Public site, Default theme](docs/images/site-home.png) | ![A recipe with its details](docs/images/site-recipe.png) |
| **Default theme:** card grid, featured posts, dark mode | **Recipes:** times, servings and ingredients |
| ![Dashboard overview](docs/images/dashboard-overview.png) | ![Markdown editor with live preview](docs/images/dashboard-editor.png) |
| **Dashboard:** key numbers, views chart, drafts | **Editor:** Markdown with live preview |
| ![The page designer](docs/images/dashboard-designer.png) | ![Built-in page layouts](docs/images/dashboard-design.png) |
| **Page designer:** layers, canvas, settings for each screen size | **Design:** pages, sections, layouts and form entries |
| ![Storage and CDN settings](docs/images/dashboard-storage.png) | ![Themes and the AI theme builder](docs/images/dashboard-appearance.png) |
| **Storage and CDN:** S3, R2, Cloudinary, Bunny, Azure and more | **Appearance:** themes, previews, AI theme kit |
| ![Editor in dark mode](docs/images/dashboard-editor-dark.png) | ![Features page](docs/images/dashboard-features.png) |
| **Dark mode:** follows the system, or choose it in the user menu | **Features:** choose what the site is for |

<sub>Screenshots show a demo site with several features turned on. The Metro theme: [docs/images/theme-metro.png](docs/images/theme-metro.png).</sub>

## Features

### Writing and content

- **Markdown editor** with a toolbar, keyboard shortcuts, split or full-screen live preview (rendered by the server, so it
  matches the published page), list continuation, and local autosave that offers to restore unsaved work.
- **Drag, drop or paste images** straight into a post; uploads show progress.
- **Rich embeds without plugins:** a link to a video or audio file becomes a player; a YouTube or Vimeo link on its own
  line becomes a responsive embed. Tables, task lists, footnotes and strikethrough are supported.
- **Publishing:** drafts, scheduled posts, featured posts, tags, excerpts, custom URLs and meta descriptions, plus a preview
  link for drafts.
- **Pages** managed in one place: order (drag to reorder), menu entry, address, status and settings.
- **Roles:** admin, editor and author, each with sensible permissions. Authors manage only their own posts and files.

### Page designer

- **Design pages visually** in the dashboard's *Design* section: frames, text, headings, pictures, buttons, icons, video,
  dividers and spacers, arranged as columns, rows, grids or freely placed with snapping guides.
- **Drag to arrange** on the canvas or in the layers tree, resize with handles, edit text in place with bold,
  italic and links, zoom and pan.
- **Desktop, tablet and phone:** see the page at each size and change anything for smaller screens only; changes are
  marked and can be reset.
- **Start fast:** built-in layouts (landing page, about, pricing, coming soon) and sections (heroes, features, numbers,
  testimonial, pricing, questions, gallery, call to action, contact, footer).
- **Forms** for messages, sign-ups and requests, with required fields, spam protection, an email to the admins for
  each entry, and an inbox of entries in the dashboard (with CSV download).
- **Reuse your work:** save any part of a page as a section and link it into other pages (change it once, every page
  follows), or save a whole page as a layout for new pages.
- **Inside the theme or full canvas:** keep the theme's header and footer around the design, or design the whole page.
- Eight bundled fonts served from your own site, and the theme's own fonts and colours right in the canvas.
- Undo and redo, copy and paste between pages, keyboard shortcuts, and a preview with the real theme.

### Features: what the site is for

Choose what the site does, at setup or later from the *Features* page, and combine as many as you like: a food blog
with recipes, a band site with events and downloads, an agency with a portfolio and job board. Each feature adds its
own dashboard section, its own pages on the site with the right details for that kind of content, starter pages such
as About and Contact, and a place in the site menu. Turning one off keeps everything you added.

| Feature | Details it keeps | Feature | Details it keeps |
|---|---|---|---|
| Blog | Posts, tags, featured posts, RSS | Podcast | Episode audio, number, season, guests |
| Recipes | Prep and cook time, servings, ingredients | Portfolio | Client, year, role, live link, gallery |
| Events | Starts, ends, venue, address, price, tickets | Real estate | Price, status, bedrooms, floor area |
| Jobs | Company, location, remote, salary, apply link | Restaurant menu | Price, course, dietary, available now |
| Downloads | Apps and files, releases per platform, checksums, download counts | Reviews | Product, rating, price, pros, cons |
| Images | Photo albums and galleries, camera, lens, location | Travel | Destination, best time, budget, map |
| Courses | Lessons, level, duration, video, resources | Documentation | Sections, order, version |
| Changelog | Version, release type, highlights | Case studies | Industry, client, result |
| Campaigns | Goal, money raised, donate and volunteer links | Magazine | Subtitle, section, sponsored |
| News | Dateline, source, breaking news | Newsletter archive | Issue number, sent on |
| Video | Uploads or YouTube, Vimeo and Twitch links, series, episodes | Music | Artists, albums, tracks, an album player |
| Live streaming | HLS, YouTube, Twitch or Vimeo streams, schedule, live badge, replays | | |

### Themes

- **One folder per theme**, covering posts, pages and any of the features. Anything a theme leaves out is shown with the
  Default theme, so nothing breaks.
- **Four bundled themes:** Default (editorial, dark mode, supports every feature), Metro, Lumen and Journal.
- **Theme bundles:** a whole theme in one file, for importing, exporting and sharing.
- **Build a theme with AI:** download the theme kit from *Appearance*, give it to any AI assistant with a description of the
  look you want, and import the theme it returns. Every template is checked before installing.
- **1.x themes** are converted automatically.
- Live **preview** of any installed theme before activating it.
- **Menus:** choose which links go in the header and which in the footer, add your own links, and drag to reorder.
  The header shows the first few and puts the rest under "More".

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

- A **dashboard that works like a desktop app**: open several things at once in tabs (editing opens in its own tab, so
  the list you came from stays open), pop anything out into a floating window you can move, resize, minimise and
  maximise, and right-click anything for more actions. The sidebar and editor columns can be resized, the sidebar
  folds down to icons, and a command palette (Ctrl+K) finds any section, action or post. It fills any screen, from a
  phone to a wide monitor, in light or dark mode, can run full screen (Alt+Enter), with keyboard shortcuts and
  unsaved-changes protection.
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

Penrook needs **PHP 8.1 or newer** and **MySQL, MariaDB or PostgreSQL**; shared hosting is fine. Upload the one-file
installer (or the release package) to your server, open it in a browser, and the installer walks you through the rest: database, what the site is for, a theme,
a few settings and your admin account.

Step-by-step instructions, web server examples and optional extras are in the [installation guide](docs/installation.md).

**Coming from Penrook 1.x?** Install Penrook on the same database: your posts, pages, media, tags and
subscribers are imported automatically, the old data is kept as a backup, and your 1.x themes can be converted.

## Documentation

| Guide | |
|---|---|
| [Installation](docs/installation.md) | Requirements, web server setup, installer, upgrading from 1.x |
| [Configuration](docs/configuration.md) | The config file, settings, rendering modes |
| [Features](docs/features.md) | Everything a site can be used for, and how features work |
| [Designing pages](docs/design.md) | The page designer: layouts, sections, screen sizes, shortcuts |
| [Themes](docs/themes.md) | Theme structure, checking and packing themes |
| [Theme kit](docs/penrook-theme-kit.md) | Every template, variable, form and route (also used by the AI theme builder) |
| [Public API](docs/api.md) | Endpoints for posts, pages, tags and feature items |
| [Plugins and hooks](docs/plugins.md) | Writing plugins, events and filters |
| [Command line](docs/cli.md) | Migrations, cache, users, themes and updates |
| [Penrook Server](docs/server.md) | Run sites on your own computer or server in one click |
| [Development](docs/development.md) | Local setup, TypeScript, test services, tests, project layout |

## Roadmap

- **A refreshed, plainer dashboard design**, and dedicated page designs for every feature in the Default theme.
- **Node.js engine** serving the same themes and database; **MongoDB** support.
- **One-click server installer** for Windows, macOS and Linux.

## Contributing

Issues and pull requests are welcome. Read the [contributing guide](.github/CONTRIBUTING.md) to set up a development copy
and see what a good pull request looks like.

## Author

Made by **Moses Henen** · [github.com/dev-henen](https://github.com/dev-henen)

## License

Penrook is distributed under its own license, see [LICENSE](LICENSE). Bundled themes have their own theme license
(`LICENSE` in each theme folder), and third-party components keep theirs, listed in [LICENSES](LICENSES).
