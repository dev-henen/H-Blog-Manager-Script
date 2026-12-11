# One-click server installer (future feature)

**Status:** started 2026-12-11 (code in `desktop/`). Done so far: `penrook install` (non-interactive install) and the Rust
helper (`desktop/helper`). This document records the idea and the decisions.

## Goal

A desktop installer for **Windows, macOS and Linux** that turns any computer or server into a live Penrook site in one
click, for people with no technical knowledge.

Think of it like Docker (and Docker Desktop), but made for this one app: the installer brings everything Penrook needs, configures it, keeps it
running, and (optionally) puts it online on the owner's own domain. The owner then only has to buy a domain, connect it, and
start publishing.

## What the user experiences

1. Download the installer for their system and run it.
2. Answer a few questions. **Every question has a recommended answer, so they can just press Continue:**
   - **Database:** MySQL, MariaDB, PostgreSQL or MongoDB (or "use an existing database server").
   - **Engine:** PHP or Node.js. Both are packaged; the recommended one is preselected.
   - **Going online:** Cloudflare Tunnel, ngrok, another option, or "only on this computer for now".
   - **Start automatically** when the computer starts (on by default; can be turned off later).
   - **Domain** (optional): connect a domain now or later.
3. The installer downloads what was chosen, sets everything up, and opens Penrook's web installer (or completes it for them:
   site name and admin account).
4. The site is running. The server management app shows it as a **project**, with start, stop, back up, update and connect a
   domain. More sites are added the same way: **New project** in the app.

## Components

### Installer packages

| System | Package | Notes |
|---|---|---|
| Windows | `.exe` or `.msi` | Code-signed, otherwise SmartScreen warns |
| macOS | `.pkg` or `.dmg` | Signed and notarised by Apple; separate builds (or a universal build) for Apple silicon and Intel |
| Linux | `.deb`, `.rpm`, AppImage, plus a one-line install script | x86-64 and ARM64 (e.g. Raspberry Pi) |

### Runtimes (packaged)

- **PHP** with the extensions Penrook uses (`pdo_mysql`, `pdo_pgsql`, `mbstring`, `fileinfo`, `zip`, `gd`, `curl`, `redis`).
- **Node.js** for the Node engine (requires the Node engine milestone, written in TypeScript).
- **A production web server.** PHP's built-in server is for development only. Options to evaluate: Caddy (single binary,
  automatic HTTPS) with PHP-FPM or FastCGI, or FrankenPHP (Caddy with PHP built in; check Windows support).

### Databases (downloaded during setup, not bundled)

Downloading the chosen database from its official source during setup keeps the installer small and avoids redistributing
software under licences that restrict it.

| Database | Licence to check before shipping | Penrook support today |
|---|---|---|
| MySQL Community | GPL | Supported |
| MariaDB | GPL | Supported (tested) |
| PostgreSQL | PostgreSQL licence | Supported (tested) |
| MongoDB Community | SSPL (redistribution limits) | **Not yet**: depends on the MongoDB backlog item |

The installer creates the database, a dedicated user with a generated password, and writes `config/config.php`.

### Going online (tunnels)

A tunnel publishes the site without opening router ports, and works behind home internet connections.

| Option | Account needed | Custom domain | Notes |
|---|---|---|---|
| Cloudflare Tunnel (`cloudflared`) | Free Cloudflare account for a custom domain; quick tunnels work without one | Yes, with the domain on Cloudflare | Free, HTTPS included. **Proposed default** |
| ngrok | Free account (auth token) | Paid plans; one free static subdomain | Simple setup |
| Others to evaluate | Varies | Varies | Tailscale Funnel, self-hosted frp, or classic port forwarding with Caddy's automatic HTTPS |
| None | No | No | Site is only reachable on this computer or local network |

"Connect a domain" walks the owner through the steps for the chosen tunnel, then sets Penrook's site address.

### Run on start-up (service)

Registers Penrook (web server, engine, database, tunnel) as a background service, on by default and switchable off:

- **Windows:** a Windows service (via a service wrapper such as WinSW or NSSM, or a native service host).
- **macOS:** `launchd` agents or daemons.
- **Linux:** `systemd` units.

### Server management app (like Docker Desktop, for Penrook)

A desktop app with a **server management dashboard**, so everything is done without a terminal. Decided (2026-12-07):
**one machine can host several sites.** Each site is a **project**, and the owner adds more by creating a new project in the
app.

**Projects**

- **New project:** the same questions as the first setup (site name, database, engine, going online, domain), each with a
  recommended answer. Shared parts are reused: a database server that is already running gets a new database and user
  instead of a second server.
- Each project has its own folder, configuration, database, uploads, port and (optionally) domain, so projects never see
  each other's data.
- **Project list** with status at a glance: running or stopped, address, domain, engine, database, disk usage.
- Per project: **start, stop, restart**, open the site, open its Penrook dashboard, view **logs**, **back up and restore**,
  **update**, change the domain or tunnel, turn **start on boot** on or off, and **delete** (with an option to export the
  data first).

**Server-wide**

- Status and resource use (CPU, memory, disk) of the shared services: web server, PHP and Node runtimes, database servers,
  tunnel.
- Install, update or remove database servers and runtimes; see which projects use them.
- One web server routes each domain to its project; one tunnel can publish several hostnames (Cloudflare Tunnel supports
  several hostnames per tunnel).
- Settings: start the app with the computer, update channel, backup location, notifications.

**Technology: .NET with Avalonia, plus Rust for heavy work; one codebase for Windows, macOS and Linux** (decided 2026-12-07). A native desktop app (compiled .NET,
no web view wrapper such as Electron or Tauri), written once in C#:

| Part | Technology | Notes |
|---|---|---|
| Core service | .NET Worker Service | Does the real work: projects, downloads, services, tunnels, backups. Runs in the background as the start-up service (Windows service, systemd unit, launchd daemon); the .NET hosting libraries support all three |
| Desktop app | **Avalonia UI** | Cross-platform .NET UI that runs on Windows, macOS and Linux from the same code |
| Heavy tasks | **Rust** | For work that is memory intensive or needs maximum speed (see below) |

Note: **.NET MAUI does not support Linux** (Windows, macOS, iOS, Android only), which is why the app uses Avalonia.

**Where Rust is used.** C# stays the main language; Rust handles the parts where memory use or speed matters most. Likely
candidates (confirm by measuring before moving anything):

- Downloading runtimes and databases: streaming, resume, checksum and signature checks.
- Backups and restores: streaming compression and encryption of databases and uploads without loading them into memory.
- Live resource monitoring and log tailing/search across all projects.
- Fast file operations on large uploads folders (copying, hashing, size scans).

How .NET and Rust work together:

- **In-process library:** Rust built as a native library with a C interface, called from C# through P/Invoke (bindings can be
  generated, e.g. with csbindgen). Best for short, frequent calls such as hashing or monitoring.
- **Helper processes:** small Rust command-line programs started by the core service for long jobs (backups, large downloads),
  reporting progress over stdout. A crash in a helper cannot take the core service down.
- Rust code is cross-compiled for each target the app ships for: Windows (x64, ARM64), macOS (Apple silicon, Intel) and Linux
  (x64, ARM64), and bundled with the matching .NET build.

The app talks to the core service through a local API, so the server keeps running when the app is closed. The app follows
Penrook's design rules: plain monochrome, light and dark mode, SVG icons, skeleton loading while data loads.

## Design principles

- **Defaults for everything.** Someone who presses Continue on every screen ends up with a working, secure, online site.
- **Everything configured for them:** ports, permissions, passwords, HTTPS, background jobs (cron equivalent), cache.
- **Safe by default:** generated passwords, database reachable only locally, the dashboard served over HTTPS when online,
  automatic security updates offered.
- **Uninstall cleanly**, with an option to keep or export the site's data.
- **No emojis in the UI; SVG icons only** (project rule).

## Depends on (do these first)

- Release packages for Penrook (backlog: one-file installer and GitHub release workflow).
- Node.js engine (TypeScript) for the Node option.
- MongoDB support (repository bindings and a Mongo implementation) for the MongoDB option.
- Penrook's web installer accepting answers non-interactively, so the desktop installer can complete setup.

## Decisions (2026-12-11, proposed; change if needed)

- **Default database: PostgreSQL**, from the portable builds at github.com/theseus-rs/postgresql-binaries (Windows, macOS
  and Linux, x64 and ARM64, each with a SHA-256 file). "Use an existing database server" covers MySQL and MariaDB.
- **Engine: PHP** for now. PHP builds: windows.php.net (official, includes `php-cgi.exe`, SHA-256 listed) on Windows;
  static-php-cli builds (dl.static-php.dev, `common` set: has pdo_pgsql, pdo_mysql, gd, zip, mbstring, curl, redis) with
  PHP-FPM on macOS and Linux. The Node and MongoDB choices stay hidden until those exist.
- **Web server: Caddy** in front of one shared PHP pool (PHP-FPM, or a set of `php-cgi` processes on Windows); one shared
  PostgreSQL server; each project has its own folder, database, user and local port.
- **Going online: cloudflared** quick tunnels (no account) to start, named tunnels for a custom domain.
- **App and core service talk over a local HTTP API** on 127.0.0.1 with a token in the data folder.
- **Rust** does downloads (resume, SHA-256/512), unpacking, backups and folder sizes, as a helper program reporting JSON lines.
- Warn when the disk has less than 2 GB free or the machine less than 1 GB of free memory; no fixed project limit.
- Runtimes and databases are updated side by side (the previous version is kept for rollback); a backup is taken first.

## Open questions

- Which database and engine are the recommended defaults?
- Whether the app talks to the core service over a local HTTP API or a named pipe / Unix socket?
- Which tasks actually move to Rust (decide by profiling the .NET version first)?
- Limits per machine: how many projects, and how to warn when the computer is short on memory or disk?
- How to update bundled runtimes and databases safely (with backups and rollback)?
- Code-signing certificates (Windows) and an Apple Developer account (macOS) are needed for trusted installers.
- Antivirus and firewall prompts on first run: how to explain them to non-technical users.
