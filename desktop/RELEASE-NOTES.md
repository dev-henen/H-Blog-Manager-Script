Penrook Server runs Penrook sites on your own computer or server: it brings the database, PHP and the web server, sets
everything up, keeps it running, and can put a site online. See the [Penrook Server guide](https://github.com/dev-henen/penrook/blob/main/docs/server.md).

| System | Download |
|---|---|
| Windows (x64; also runs on ARM) | `penrook-server-windows-x64.msi` |
| macOS (Apple silicon / Intel) | `penrook-server-osx-arm64.zip` / `penrook-server-osx-x64.zip` |
| Linux (x64 / ARM64) | `curl -fsSL <this release>/penrook-server-install.sh \| sudo sh`, or `penrook-server-linux-<arch>.tar.gz` |

The installers are not code-signed yet: Windows SmartScreen may warn ("More info", then "Run anyway"), and on macOS
right-click the app and choose Open the first time.
