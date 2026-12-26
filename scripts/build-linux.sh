#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "$(uname -sm)" in
  'Linux aarch64'|'Linux arm64') ;;
  *) echo "Build the Ubuntu ARM64 package on Linux ARM64 (Ubuntu 22.04 recommended)." >&2; exit 1 ;;
esac

root=$PWD
helper=apps/desktop/src-tauri/resources/frpc
if ! file "$helper" | grep -q 'ELF 64-bit.*ARM aarch64' || [ ! -x "$helper" ] || [ ! -f apps/desktop/src-tauri/resources/frp-LICENSE ]; then
  ./scripts/prepare-frpc.sh
fi

cd apps/desktop
npm ci --no-fund --no-audit
npm run linux
version=$(node -p 'require("./package.json").version')
name="WorkCody_${version}_arm64.deb"
deb="src-tauri/target/release/bundle/deb/$name"
[ "$(dpkg-deb -f "$deb" Architecture)" = arm64 ]
[ "$(dpkg-deb -f "$deb" Version)" = "$version" ]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
dpkg-deb -x "$deb" "$work"
resources="$work/usr/lib/WorkCody/resources"
test -x "$work/usr/bin/workcody"
test -s "$resources/hong-kong.crt"
test -s "$resources/hong-kong-legacy.crt"
test -s "$resources/frp-LICENSE"
test "$("$resources/frpc" --version)" = 0.72.1
mkdir -p "$root/artifacts/linux"
install -m 644 "$deb" "$root/artifacts/linux/$name"
cd "$root/artifacts/linux"
sha256sum "$name" >"$name.sha256"
printf 'Built %s/artifacts/linux/%s\n' "$root" "$name"
