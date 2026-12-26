# WorkCody 0.1.5 · Development preview

WorkCody helps people link T3 Code environments on Apple Silicon Macs and Ubuntu ARM64 desktops. The English UI shows live local readiness, outbound T3 links and managed FRP tunnels. Project selection, approvals, task delegation and results stay in T3 Code.

[Latest public release](https://github.com/xukongwanli/WorkCody/releases/latest) · [Changes in 0.1.5](releases/v0.1.5.md)

## Connect two devices

Use a trusted relay and keep WorkCody and T3 Code open on both devices. Install the T3 CLI on each sender. Check the receiving device's project, provider and approval settings in T3 Code.

1. Select the same server on both devices. **Hong Kong** requires the [Guest service](releases/hk-operations.md). The v0.1.4 shared-token deployment cannot issue grants. For a self-hosted STCP relay, choose **Add Custom Server** and verify the server with its owner. Custom servers use system-trusted TLS and their own access rules.
2. In **New Connection**, choose **Create Connection**. Pick **Send Tasks**, **Receive Tasks** or **Two-way Teamwork**. Add an optional local name, create the invitation and share it privately. The other person selects **Join Connection**, pastes the invitation and confirms the server, direction and any service that will be forwarded.
3. The receiver opens T3 Code or runs `t3 pair` and privately sends the one-time code to the sender. The sender verifies the target and selects **Supervised** or **Read-only** in **Pair with T3**, then chooses **Link Device**. WorkCody derives the address from the running visitor. A unique live Link with the expected environment and port can be reused.
4. Use T3 Code to select the project, delegate work, approve actions and view results. Progress and results travel over the same direction. To initiate work both ways, repeat pairing with roles reversed.

**Treat the invitation as a secret.** Anyone with that invitation and valid relay access can reach the forwarded service. The invitation contains separate STCP secrets for each direction. Share pairing codes separately. If an invitation leaks, stop the affected receiving tunnel, change its secret and distribute the replacement privately. Review any T3 authorizations under Sharing & access.

## Guest access

Selecting **Continue as Guest** starts a six-hour grant for this device. Each of three manual renewals adds six hours. Early renewal preserves remaining time and running tunnels. After expiry, renewal starts a fresh six hours when available. Reconnect manually. After all 24 granted hours expire, use a trusted custom server for new connections. Each participant has a separate allowance.

The Hong Kong FRP endpoint is `hk.relay.workcody.app:7000`. Grant requests go to the same hostname over HTTPS. The app reads the Guest credential from macOS Keychain or a mode-0600 file at `$XDG_CONFIG_HOME/workcody/hk.guest-v1.token` on Ubuntu (default `~/.config/workcody/`). Local root or processes running as your Linux user can access that file. Exclude it and any unfinished registration file from shared backups. Renewing never replaces the credential. The old provisioning commands are retired.

**Test Connection** checks relay TLS and login. A running FRPC or an open local port alone cannot confirm T3 reachability. Check the target through the current Send Tasks tunnel. WorkCody allows up to 90 seconds for a dropped control session to recover. Expiry, revocation and a manual stop end retries.

## Upgrading and reconnecting

Keep the original invitation privately for reconnection. For v0.1.4 shortcuts, use the saved tunnel name and original secret. Both devices need current access to the same relay. Confirm the original receiver registers first on the upgraded relay. A conflicting name or occupied visitor port requires explicit resolution.

The first write of old settings creates `relay.pre-v0.1.5.json` beside `relay.json` in `~/Library/Application Support/app.workcody.desktop/` on macOS or `$XDG_CONFIG_HOME/app.workcody.desktop/` on Linux. The backup excludes credentials. To restore, quit WorkCody, keep the newer settings separately and copy the backup over `relay.json`. Relay selection, custom profiles, directions and port reservations survive migration. Forgetting a shortcut keeps its port reserved. Stopping a forward leaves T3 authorizations intact. Manage old direct links in T3 Code.

## Install

On Ubuntu ARM64, run `sudo apt install ./WorkCody_0.1.5_arm64.deb` from the download directory. The build targets Ubuntu 22.04 ARM64 with WebKitGTK 4.1.

On Apple Silicon, open `WorkCody_0.1.5_aarch64.dmg`, drag WorkCody into Applications, then eject the image. This preview uses an ad hoc signature and has no Apple notarization. Verify the installer source and SHA-256 first. Follow [Apple’s first-open guidance](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac) for trusted builds. A changed signature can cause a Keychain prompt.

## Settings and updates

Open **Settings** at the bottom of the sidebar. Set the theme, initial screen, default connection direction, status refresh interval and preferred relay. Connection defaults apply to new forms. Start and stop tunnels explicitly. WorkCody monitors running tunnels even if you choose manual refresh for linked devices.

Click the toolbar version or choose **Settings → Updates**. On macOS, the **WorkCody** menu also offers **About WorkCody** and **Check for Updates…**.

- While open, WorkCody checks the latest public GitHub release in the background once per 24 hours by default. Select **Weekly** or **Manually** to change this. No GitHub account or CLI is required.
- **Update Available** shows the stable version and release notes. **Remind Me Later** pauses the badge for 24 hours. **Skip This Version** suppresses it for this release. A successful manual check shows the result again.
- **Download Update** downloads the matching ARM64 installer. WorkCody rechecks the release, compares the file size and SHA-256 digest with the public GitHub asset metadata and saves it to Downloads. It preserves a different file with the same name. If GitHub supplies no matching digest or installer, use **GitHub Releases** to review the available files.
- Integrity checking relies on GitHub metadata. Independent publisher signature verification is still pending. Quit WorkCody before installing manually. Quitting stops managed tunnels.
- If you are upgrading from 0.1.2, download the matching installer directly from GitHub.

## Build from source

Use Node 22.12+ or 24, npm and current stable Rust. Both scripts fetch the matching FRPC 0.72.1 release when missing, verify the archive SHA-256 and package the FRP license. Run from the repository root.

**Apple Silicon** requires Apple Command Line Tools. The script also recognizes a project-local Rust installation in `.tools`.

```sh
./scripts/build-mac.sh
./scripts/check-mac-package.sh
```

The macOS script writes only the DMG to `dist/`. After verification it removes the generated Tauri app bundle and the legacy `dist/WorkCody.app`. The script leaves the copy in Applications untouched. The package check mounts the DMG read-only and verifies its version, signature, resources, Applications shortcut and cleanup.

**Ubuntu 22.04 ARM64** requires the build dependencies below. These are unnecessary for installing the finished package. Build on the target architecture with a clean Linux working tree.

```sh
sudo apt update
sudo apt install build-essential curl ca-certificates file pkg-config libssl-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf
./scripts/build-linux.sh
```

The Debian package and SHA-256 file go to `artifacts/linux/`. To force a fresh download of the upstream helper, run `./scripts/prepare-frpc.sh` before building.

## Preparing a release

On an Apple Silicon Mac with Docker Desktop running, use the following command in the repository root. It updates the desktop package, Rust package and both lockfiles to the given stable version. Omit the argument to rebuild the current version.

```sh
./scripts/prepare-release.sh 0.1.5
```

The script runs the frontend, Rust and WebView checks on both platforms, builds the DMG locally and builds the DEB in an Ubuntu ARM64 container. Docker caches the builder image, Cargo registry, Rust target and npm downloads. The container receives an explicit list of build inputs. It has no mount of your home directory. The script leaves installed apps alone and makes no Git changes beyond working-tree file edits.

Review `artifacts/release-v0.1.5/Release-notes.md`. This comes from `releases/v0.1.5.md` or a template if the source file is absent. Create a stable GitHub release tagged `v0.1.5` from your intended commit and paste the notes into the description. Upload both installers and `SHA256SUMS.txt` from the release's `assets/` directory. Mark the release as latest. Publishing is a manual step.

## Verification

With the native toolchain on PATH and the matching FRP resources prepared, run these checks from `apps/desktop`.

```sh
npm test
npm run check
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --release --all-targets --all-features --manifest-path src-tauri/Cargo.toml -- -D warnings
```

Four Rust tests are opt-in. The [Guest relay guide](releases/hk-operations.md#local-verification-and-server-build) covers the isolated two-way T3 test named `guest_pairing`. Run `tests::local_installation_responds` with a live local T3 service and Codex, and `updates::tests::public_download` with network access. The download test saves a real release installer in a temporary directory. For `relay::loopback`, set `WORKCODY_TEST_FRPS` to the absolute path of the matching FRPS 0.72.1 binary with OpenSSL 3 on PATH. It runs an ephemeral loopback server to check certificate rejection, reconnection, port reuse and revoked login. Pass the test name and `-- --ignored` to the cargo test command.

The optional UI test uses an isolated WebView and temporary configuration, with a static display fixture for a disconnected device. It checks the invitation and settings flows at two window sizes without pairing or starting a tunnel. Normal builds exclude the test driver.

```sh
# Linux ARM64, inside a graphical session
npm run linux -- --features ui-check
work=$(mktemp -d)
dpkg-deb -x src-tauri/target/release/bundle/deb/WorkCody_0.1.5_arm64.deb "$work"
"$work/usr/bin/workcody" --check-ui

# macOS
npm run mac -- --features ui-check
./src-tauri/target/release/bundle/macos/WorkCody.app/Contents/MacOS/workcody --check-ui
```

The macOS UI check above intentionally leaves a development bundle in the Tauri target directory. Finish with `./scripts/build-mac.sh` from the repository root to produce a clean distribution. Set `WORKCODY_UI_RELEASE=current` or `WORKCODY_UI_RELEASE=available` for a live assertion on the public GitHub release. Without this option the tests do not require GitHub to answer.

## Operating the test relay

The [operator guide](releases/hk-operations.md) covers first installation on a dedicated host, credential handling, migration and retirement. Packaging never deploys or retires a server.

## Scope

- The adapter targets T3 CLI 0.1.17 and checks local runtime metadata against the live environment ID. CLI changes can require updates. Pairing input goes through stdin.
- A detected Codex version only confirms the executable runs. Check account access in T3 Code.
- Normal shutdown stops managed tunnels. Local settings retain relay address and visitor port assignments. Reopening a tunnel requires its secret again. Recovery uses the running FRPC process. A failed helper needs a manual retry.
- Team discovery, persistent resume, Git and SMB inspection, distribution signing and multi-device acceptance remain open.
- Reserve the complete directed cycle, independent revocation, parallel delegation, project checks and network-switch scenarios for three real machines. Do not simulate a third machine on two devices.
