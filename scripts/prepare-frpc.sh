#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
version=0.72.1
case "$(uname -sm)" in
  'Darwin arm64')
    os=darwin
    digest=05b04f1b23ada78c1bd683f510914e4631e8726a3c069a2ab0327600b0aea6cc
    ;;
  'Linux aarch64'|'Linux arm64')
    os=linux
    digest=3e871c34999cc25a20078fe3ccd3e58c6bdd339abe7a07320c5431cb08f0ce2d
    ;;
  *) echo "WorkCody supports macOS and Linux on ARM64." >&2; exit 1 ;;
esac
package="frp_${version}_${os}_arm64"
archive="$package.tar.gz"
dest="$PWD/apps/desktop/src-tauri/resources"
mkdir -p "$dest"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
curl -fLsS --retry 3 "https://github.com/fatedier/frp/releases/download/v$version/$archive" -o "$archive"
if [ "$os" = linux ]; then
  printf '%s  %s\n' "$digest" "$archive" | sha256sum -c -
else
  printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c -
fi
tar xzf "$archive" "$package/frpc" "$package/LICENSE"
# The test server stays in the isolated builder. Never add it to app resources.
if [ "${1:-}" = "--test-server" ]; then
  tar xzf "$archive" "$package/frps"
  install -m 755 "$package/frps" "${WORKCODY_TEST_FRPS:?Set an absolute test server path}"
fi
install -m 755 "$package/frpc" "$dest/frpc"
install -m 644 "$package/LICENSE" "$dest/frp-LICENSE"
"$dest/frpc" --version
