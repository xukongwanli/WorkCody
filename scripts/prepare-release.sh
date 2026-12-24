#!/bin/bash
# Run on Apple Silicon with Docker Desktop. All outputs stay local.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $(uname -sm) != 'Darwin arm64' ]]; then
  echo "Run this two-platform release build on an Apple Silicon Mac." >&2
  exit 1
fi
version=${1:-$(node -p 'require("./apps/desktop/package.json").version')}
docker info >/dev/null
if [[ -x .tools/cargo/bin/cargo ]]; then
  export CARGO_HOME="$PWD/.tools/cargo" RUSTUP_HOME="$PWD/.tools/rustup"
  export PATH="$CARGO_HOME/bin:$PATH"
fi
node scripts/set-version.mjs "$version"
./scripts/prepare-frpc.sh
(
  cd apps/desktop
  npm ci --no-fund --no-audit
  npm test
  npm run build
  cd src-tauri
  cargo fmt --check
  cargo test --locked --release
  cargo clippy --locked --release --all-targets --all-features -- -D warnings
  cd ..
  npm run mac -- --features ui-check
  ./src-tauri/target/release/bundle/macos/WorkCody.app/Contents/MacOS/workcody --check-ui
)
./scripts/build-mac.sh
./scripts/check-mac-package.sh
./scripts/linux-container.sh
mac="WorkCody_${version}_aarch64.dmg"
linux="WorkCody_${version}_arm64.deb"
(cd artifacts/linux && shasum -a 256 -c "$linux.sha256")
release="artifacts/release-v$version"
mkdir -p "$release/assets"
install -m 644 "dist/$mac" "artifacts/linux/$linux" "$release/assets/"
(
  cd "$release/assets"
  shasum -a 256 "$mac" "$linux" >SHA256SUMS.txt
  shasum -a 256 -c SHA256SUMS.txt
)
if [[ -f "releases/v$version.md" ]]; then
  cp "releases/v$version.md" "$release/Release-notes.md"
elif [[ ! -e "$release/Release-notes.md" ]]; then
  printf '# WorkCody v%s\n\n## What changed\n\n## Installation\n\n- Apple Silicon — %s\n- Ubuntu ARM64 — %s\n' \
    "$version" "$mac" "$linux" >"$release/Release-notes.md"
fi
printf 'Review %s/Release-notes.md and upload the three files in %s/assets when ready.\n' "$release" "$release"
