#!/bin/sh
# Builds "Penrook Server.app" from a published osx-<arch> folder: ./make-app.sh <publish-dir> <out-dir> <version>
# The service (penrook-server) and helper live inside the bundle; the app starts the service if it is not running,
# and "penrook-server install-service" (run from the app's folder) makes it start at sign-in.
set -eu
PUB="$1"; OUT="$2"; VERSION="$3"
APP="$OUT/Penrook Server.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp -a "$PUB"/. "$APP/Contents/MacOS/"
chmod +x "$APP/Contents/MacOS/Penrook Server" "$APP/Contents/MacOS/penrook-server" "$APP/Contents/MacOS/penrook-helper"
if command -v sips >/dev/null && command -v iconutil >/dev/null; then
  ICONSET="$OUT/penrook.iconset"; mkdir -p "$ICONSET"
  for s in 16 32 64 128 256 512; do sips -z $s $s "$PUB/penrook-192.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null; done
  iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/penrook.icns" && rm -rf "$ICONSET"
fi
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Penrook Server</string>
  <key>CFBundleDisplayName</key><string>Penrook Server</string>
  <key>CFBundleIdentifier</key><string>dev.penrook.server.app</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleExecutable</key><string>Penrook Server</string>
  <key>CFBundleIconFile</key><string>penrook.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST
echo "Made $APP"
