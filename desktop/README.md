# Penrook Server (desktop/)

The one-click server for Penrook: a background service that runs sites (database, PHP, web server, tunnels) and a
desktop app to manage them. Plan and decisions: [docs/future/one-click-server-installer.md](../docs/future/one-click-server-installer.md);
user guide: [docs/server.md](../docs/server.md).

| Folder | What |
|---|---|
| `helper/` | `penrook-helper` (Rust): downloads with resume and checksums, unpacking, backups, folder sizes; JSON lines on stdout |
| `src/Penrook.Server.Core/` | The core: catalogue of pinned runtimes, runtimes, supervisor, PostgreSQL, PHP pool, Caddy, projects, tunnels |
| `src/Penrook.Server.Service/` | `penrook-server`: hosts the core and the local API (127.0.0.1:47800, token in `config/api-token`); `install-service` |
| `src/Penrook.Server.App/` | The desktop app (Avalonia), talks to the API |
| `tests/Penrook.Server.Tests/` | Unit tests; end-to-end tests with `PENROOK_SERVER_E2E=1` |
| `tools/update-catalogue.mjs` | Re-pins the runtimes (versions, URLs, SHA-256) into `catalogue.json` |
| `tools/AppShots/` | Renders the app's window to PNG without a display |
| `installer/` | Windows MSI (WiX 5), Linux install scripts, macOS app bundle |

## Build and test

```sh
cd desktop/helper && cargo build --release            # on Windows add: --target x86_64-pc-windows-msvc
cd desktop && dotnet test tests/Penrook.Server.Tests  # unit tests
```

End to end (downloads PHP, Caddy, PostgreSQL; creates a site, signs in, backs up, stops, starts, deletes):
set `PENROOK_SERVER_E2E=1`, `PENROOK_HELPER=<path to penrook-helper>` and `PENROOK_PACKAGE=<a penrook-x.y.z.zip>`
(a package of this repository with `engines/php/vendor`), optionally `PENROOK_E2E_ROOT` (kept between runs).

Run the service in the foreground with a separate data folder and port:
`PENROOK_SERVER_DATA=<folder> PENROOK_SERVER_PORT=47811 penrook-server`. The app uses the same two variables.

Packages: `dotnet publish` the service and the app with `-r <rid> --self-contained` into one folder
(`publish/<rid>`), then `dotnet build -c Release` in `installer/windows` (MSI), or see `.github/workflows/server.yml`,
which builds every system and attaches them to a `server-v*` release.

Penrook Server needs a Penrook release with `penrook install` (2.0.1 or later) for new sites.
