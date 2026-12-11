#!/bin/sh
# Penrook Server for Linux: installs the app and the background service, and starts the service.
#
#   curl -fsSL https://github.com/dev-henen/penrook/releases/download/server-vX.Y.Z/penrook-server-install.sh | sudo sh
#
# or, from an unpacked penrook-server-linux-<arch>.tar.gz:  sudo ./install.sh
# Installs to /opt/penrook-server; sites and their data live in /var/lib/penrook-server.
set -eu

REPO="dev-henen/penrook"
DEST="/opt/penrook-server"

if [ "$(id -u)" != "0" ]; then echo "Run this with sudo." >&2; exit 1; fi
case "$(uname -m)" in
  x86_64|amd64) ARCH=x64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) echo "Penrook Server runs on x86-64 and ARM64 computers." >&2; exit 1 ;;
esac

HERE="$(cd "$(dirname "$0")" 2>/dev/null && pwd || echo .)"
if [ -x "$HERE/penrook-server" ]; then
  SRC="$HERE"
else
  # Download the newest Penrook Server release for this computer.
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  TAG="$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=30" | grep -o '"tag_name": *"server-v[^"]*"' | head -1 | sed 's/.*"\(server-v[^"]*\)"/\1/')"
  [ -n "$TAG" ] || { echo "Could not find a Penrook Server release." >&2; exit 1; }
  FILE="penrook-server-linux-$ARCH.tar.gz"
  echo "Downloading Penrook Server ${TAG#server-v} ($ARCH)…"
  curl -fsSL -o "$TMP/$FILE" "https://github.com/$REPO/releases/download/$TAG/$FILE"
  curl -fsSL -o "$TMP/$FILE.sha256" "https://github.com/$REPO/releases/download/$TAG/$FILE.sha256"
  (cd "$TMP" && sha256sum -c "$FILE.sha256") || { echo "The download is damaged (checksum mismatch)." >&2; exit 1; }
  mkdir -p "$TMP/x"
  tar -xzf "$TMP/$FILE" -C "$TMP/x"
  SRC="$TMP/x/penrook-server"
fi

echo "Installing to $DEST…"
if systemctl is-active --quiet penrook-server 2>/dev/null; then systemctl stop penrook-server; fi
rm -rf "$DEST.new"
cp -a "$SRC" "$DEST.new"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"
chmod +x "$DEST/penrook-server" "$DEST/penrook-helper" "$DEST/Penrook Server"
ln -sf "$DEST/penrook-server" /usr/local/bin/penrook-server

# The app in the applications menu.
mkdir -p /usr/share/applications /usr/share/icons/hicolor/192x192/apps
cp "$DEST/penrook-192.png" /usr/share/icons/hicolor/192x192/apps/penrook-server.png 2>/dev/null || true
cat > /usr/share/applications/penrook-server.desktop <<DESK
[Desktop Entry]
Type=Application
Name=Penrook Server
Comment=Your Penrook sites on this computer
Exec="$DEST/Penrook Server"
Icon=penrook-server
Categories=Network;WebDevelopment;
DESK

"$DEST/penrook-server" install-service

# Let the person who ran this use the app.
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  usermod -aG penrook "$SUDO_USER"
  echo "Added $SUDO_USER to the penrook group: sign out and in again before opening the app."
fi
echo "Penrook Server is installed and running. Open \"Penrook Server\" from your applications menu."
