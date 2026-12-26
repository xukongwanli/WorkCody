#!/bin/bash
# Use an isolated ARM64 build environment. Never mount the user's home or repository.
set -euo pipefail
cd "$(dirname "$0")/.."
image=workcody-builder:22.04
docker build --platform linux/arm64 -t "$image" - <scripts/linux-builder.Dockerfile
container=$(docker run --platform linux/arm64 -d \
  -v workcody-cargo-registry:/root/.cargo/registry \
  -v workcody-linux-target:/code/apps/desktop/src-tauri/target \
  -v workcody-npm:/root/.npm "$image" sleep infinity)
trap 'docker rm -f "$container" >/dev/null' EXIT
tar --no-xattrs -cf - scripts/{build-linux,prepare-frpc}.sh \
  apps/desktop/{package.json,package-lock.json,index.html,public,src,tests,tsconfig.json,vite.config.ts} \
  apps/desktop/src-tauri/{Cargo.toml,Cargo.lock,build.rs,icons,resources/hong-kong.crt,resources/hong-kong-legacy.crt,src,tauri*.json} \
  | docker exec -i "$container" tar --warning=no-unknown-keyword -xf -
docker exec "$container" bash -ec '
  export WORKCODY_TEST_FRPS=/tmp/workcody-test-frps
  ./scripts/prepare-frpc.sh --test-server
  cd apps/desktop
  npm ci --no-fund --no-audit
  npm test
  npm run build
  cd src-tauri
  cargo test --locked --release
  cargo test --locked --release relay::loopback -- --ignored
  cargo clippy --locked --release --all-targets --all-features -- -D warnings
  cd ..
  npm run linux -- --features ui-check
  version=$(node -p "require(\"./package.json\").version")
  dpkg-deb -x "src-tauri/target/release/bundle/deb/WorkCody_${version}_arm64.deb" /tmp/ui-check
'
docker exec -u tester -w /home/tester -e NO_AT_BRIDGE=1 -e WEBKIT_DISABLE_DMABUF_RENDERER=1 "$container" \
  xvfb-run -a /tmp/ui-check/usr/bin/workcody --check-ui
docker exec "$container" ./scripts/build-linux.sh
mkdir -p artifacts/linux
docker cp "$container:/code/artifacts/linux/." artifacts/linux/
