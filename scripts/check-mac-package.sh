#!/bin/sh
# Verify the distributable and ensure no searchable build copies remain.
set -eu
cd "$(dirname "$0")/.."
version=${1:-$(node -p 'require("./apps/desktop/package.json").version')}
image="$PWD/dist/WorkCody_${version}_aarch64.dmg"
for bundle in dist/WorkCody.app apps/desktop/src-tauri/target/release/bundle/macos/WorkCody.app; do
  if [ -e "$bundle" ]; then
    echo "Unexpected build copy at $bundle" >&2
    exit 1
  fi
done
mount=$(mktemp -d)
trap 'rmdir "$mount"' EXIT
hdiutil attach -quiet -readonly -nobrowse -mountpoint "$mount" "$image"
trap 'hdiutil detach -quiet "$mount" && rmdir "$mount"' EXIT
app="$mount/WorkCody.app"
codesign --verify --deep --strict "$app"
test "$(readlink "$mount/Applications")" = /Applications
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = app.workcody.desktop
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"
test -x "$app/Contents/Resources/resources/frpc"
test -s "$app/Contents/Resources/resources/hong-kong.crt"
test -s "$app/Contents/Resources/resources/hong-kong-legacy.crt"
printf 'Verified WorkCody %s, Applications shortcut and cleanup.\n' "$version"
