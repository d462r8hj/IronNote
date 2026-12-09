#!/usr/bin/env bash
# Builds dist/IronNote.app (Rust core + SwiftUI app, ad-hoc signed).
#
#   ./package-macos-app.sh          # release build
#   ./package-macos-app.sh --open   # … and start it
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

./build-xcframework.sh --macos-only
(cd IronNoteApp && swift build -c release --product IronNoteMac)
BIN_DIR="$(cd IronNoteApp && swift build -c release --show-bin-path)"

APP="$ROOT/dist/IronNote.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN_DIR/IronNoteMac" "$APP/Contents/MacOS/IronNote"
if [[ -d "$BIN_DIR/IronNoteApp_IronNoteMac.bundle" ]]; then
  cp -R "$BIN_DIR/IronNoteApp_IronNoteMac.bundle" "$APP/Contents/Resources/"
fi

# App icon from the 1024 px PNG.
ICONSET="$(mktemp -d)/IronNote.iconset"
mkdir -p "$ICONSET"
SRC=IronNoteApp/Sources/IronNoteMac/Resources/icon.png
for s in 16 32 128 256 512; do
  sips -z $s $s "$SRC" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$SRC" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/IronNote.icns"

VERSION="$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Ironnote</string>
  <key>CFBundleDisplayName</key><string>Ironnote</string>
  <key>CFBundleIdentifier</key><string>io.github.d462r8hj.ironnote</string>
  <key>CFBundleExecutable</key><string>IronNote</string>
  <key>CFBundleIconFile</key><string>IronNote</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.healthcare-fitness</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

codesign --force --deep --sign - "$APP" >/dev/null
echo "==> Built $APP"
[[ "${1:-}" == "--open" ]] && open "$APP"
exit 0
