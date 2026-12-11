#!/bin/sh
# Removes Penrook Server (the app and the service). Sites and their data stay in /var/lib/penrook-server;
# delete that folder too to remove them.
set -eu
if [ "$(id -u)" != "0" ]; then echo "Run this with sudo." >&2; exit 1; fi
[ -x /opt/penrook-server/penrook-server ] && /opt/penrook-server/penrook-server uninstall-service || true
rm -rf /opt/penrook-server /usr/local/bin/penrook-server /usr/share/applications/penrook-server.desktop /usr/share/icons/hicolor/192x192/apps/penrook-server.png
echo "Penrook Server was removed. Your sites are still in /var/lib/penrook-server."
