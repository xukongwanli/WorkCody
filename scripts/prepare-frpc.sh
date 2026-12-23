#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
version=0.72.1
package="frp_${version}_darwin_arm64"
archive="$package.tar.gz"
digest=05b04f1b23ada78c1bd683f510914e4631e8726a3c069a2ab0327600b0aea6cc
dest="$PWD/apps/desktop/src-tauri/resources"
mkdir -p "$dest"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl -fLsS --retry 3 "https://github.com/fatedier/frp/releases/download/v$version/$archive" -o "$archive"
printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c -
tar xzf "$archive" "$package/frpc" "$package/LICENSE"
install -m 755 "$package/frpc" "$dest/frpc"
install -m 644 "$package/LICENSE" "$dest/frp-LICENSE"
"$dest/frpc" --version
