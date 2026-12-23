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
mkdir -p "$root/dist"
ditto "$app" "$root/dist/WorkCody.app"
codesign --verify --deep --strict "$root/dist/WorkCody.app"
printf 'Built %s/dist/WorkCody.app\n' "$root"
version=$(node -p 'require("./package.json").version')
image="$root/dist/WorkCody_${version}_aarch64.dmg"
folder=$(mktemp -d)
trap 'rm -rf "$folder"' EXIT
ditto "$app" "$folder/WorkCody.app"
ln -s /Applications "$folder/Applications"
hdiutil create -quiet -ov -format UDZO -fs HFS+ -volname WorkCody -srcfolder "$folder" "$image"
hdiutil verify -quiet "$image"
printf 'Built %s\n' "$image"
