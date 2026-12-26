#!/usr/bin/env bash
# Build against a clean, checksum-pinned upstream. Never modify the Go module cache.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
if ! command -v go >/dev/null && [[ -x "$root/.tools/go/bin/go" ]]; then
  export PATH="$root/.tools/go/bin:$PATH" GOPATH="$root/.tools/go-deps"
fi
export GOWORK=off
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
go mod download -json github.com/fatedier/frp@v0.72.1 >module.json
python3 - <<'PY'
import json, shutil
with open("module.json") as f:
    module = json.load(f)
if module["Sum"] != "h1:vVBg8P1upRs18ADKZ2Lj2ZGGA3DS1oQTkTTfr2aBPSg=":
    raise SystemExit("Unexpected FRP source checksum")
shutil.unpack_archive(module["Zip"], "source")
PY
cd source/github.com/fatedier/frp@v0.72.1
patch -p1 < "$root/apps/relay/frps.patch"
mkdir workcody
cp -R "$root/apps/relay/guest" "$root/apps/relay/cmd" workcody/
case "${1:-test}" in
  test)
    export WORKCODY_FRPC="${WORKCODY_FRPC:-$root/apps/desktop/src-tauri/resources/frpc}"
    go test -mod=readonly -count=1 -race ./workcody/... ;;
  build)
    dest="$root/artifacts/relay/$(go env GOOS)-$(go env GOARCH)"
    mkdir -p "$dest"
    cp LICENSE "$dest/frp-LICENSE"
    CGO_ENABLED=0 go build -mod=readonly -trimpath -o "$dest/workcody-frps" ./workcody/cmd ;;
  *) echo "Use test or build" >&2; exit 2 ;;
esac
