#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -sm)" != "Darwin arm64" ]; then
  echo "This preview targets Apple Silicon Macs." >&2
  exit 1
fi
if [ -x .tools/cargo/bin/cargo ]; then
  export CARGO_HOME="$PWD/.tools/cargo" RUSTUP_HOME="$PWD/.tools/rustup"
  export PATH="$CARGO_HOME/bin:$PATH"
fi
if ! file apps/desktop/src-tauri/resources/frpc | grep -q "Mach-O 64-bit executable arm64" || [ ! -x apps/desktop/src-tauri/resources/frpc ] || [ ! -f apps/desktop/src-tauri/resources/frp-LICENSE ]; then
  ./scripts/prepare-frpc.sh
fi
root=$PWD
cd apps/desktop
npm ci --no-audit --no-fund
npm run mac
app=src-tauri/target/release/bundle/macos/WorkCody.app
codesign --verify --deep --strict "$app"
version=$(node -p 'require("./package.json").version')
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = "$version"

# Assemble and verify the image before replacing a previous build.
dist="$root/dist"
test ! -L "$dist"
mkdir -p "$dist"
image="$dist/WorkCody_${version}_aarch64.dmg"
folder=$(mktemp -d "$dist/.workcody.XXXXXX")
trap 'rm -rf "$folder"' EXIT
mkdir "$folder/source"
ditto "$app" "$folder/source/WorkCody.app"
ln -s /Applications "$folder/source/Applications"
hdiutil create -quiet -format UDZO -fs HFS+ -volname WorkCody -srcfolder "$folder/source" "$folder/WorkCody.dmg"
hdiutil verify -quiet "$folder/WorkCody.dmg"
mv -f "$folder/WorkCody.dmg" "$image"
printf 'Built %s\n' "$image"

# Only remove verified WorkCody bundles at the two generated paths. Never touch /Applications.
for copy in "$app" "$dist/WorkCody.app"; do
  if [ -d "$copy" ]; then
    if [ -L "$copy" ] || [ "$(plutil -extract CFBundleIdentifier raw "$copy/Contents/Info.plist")" != app.workcody.desktop ] ||
        ! codesign --verify --deep --strict "$copy"; then
      echo "Left an unrecognized bundle untouched at $copy" >&2
      exit 1
    fi
    rm -rf "$copy"
  fi
done
