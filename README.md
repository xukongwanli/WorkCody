# WorkCody 0.1.2

WorkCody helps people link T3 Code environments on Apple Silicon Macs and Ubuntu ARM64 desktops, including Jetson AGX Orin. The English UI shows live local readiness, outbound T3 links and managed FRP tunnels. Project selection, approvals, task delegation and results stay in T3 Code.

## About WorkCody and updates

Click the version beside **WorkCody** in the toolbar on either platform. On macOS, the **WorkCody** menu also offers **About WorkCody** and **Check for Updates…**.

1. For a private repository, select **Use my GitHub CLI login for private releases**. This requires an installed `gh` signed in to github.com with access to the repository. The choice lasts for the current session. Leave it unchecked for a public check.
2. Choose **Check for Updates**. The app queries [WorkCody releases](https://github.com/xukongwanli/WorkCody/releases) only on request. It never asks you to paste a GitHub token. Relay credentials and T3 pairing codes are unrelated to version checks.
3. **Update Available** shows the newer stable version and plain-text release notes. Choose **GitHub Releases** to open the repository in your browser. Download the package for your platform and install it manually. Quit WorkCody before replacing it. Quitting stops managed tunnels.

An anonymous lookup cannot distinguish a private repository from one with no public release. A signed-in check can report that the accessible repository has no stable releases yet. A network or access error leaves the update status unknown.

## Install on Jetson Orin

Use the Ubuntu ARM64 desktop package. The build targets Ubuntu 22.04 with WebKitGTK 4.1. Run from the directory containing the downloaded package.

```sh
cd ~/Downloads
sudo apt install ./WorkCody_0.1.2_arm64.deb
```

Launch **WorkCody** from the application menu or run `workcody` in your graphical session as your normal user. Start T3 Code first. For a CLI-only T3 installation with no running service, run `t3 serve` in a separate terminal. WorkCody looks in `~/.local/bin` and `~/.t3/bin` as well as the desktop PATH. **Open T3 Code** on Linux opens the verified local service in your default browser. T3 may ask you to sign in or pair the browser separately.

For a direct T3 connection, skip the relay setup. For the Hong Kong development preset, the server owner can run the following commands as their own desktop user. Do not use sudo.

```sh
workcody --setup-hk
workcody --check-hk
```

- **Setup** prompts without echoing the input. Paste only the private FRP server token and press Enter. Existing token contents are replaced. Setup saves the file locally without contacting the relay. Do not put the token in a command, repository, shell variable or chat.
- **Storage** uses a plaintext file at `~/.config/workcody/hk.token`, or `$XDG_CONFIG_HOME/workcody/hk.token` when that variable names an absolute directory. Linux uses no keyring. WorkCody creates a private directory and requires a regular file owned by you with permissions `0600`. A single final newline is accepted. Processes running as your user or root can still read this file. Exclude it from shared backups.
- **Check** uses the bundled public certificate and FRPC to verify a control login, then disconnects. It creates no visitor, proxy or T3 Link. Refresh WorkCody after setup. The UI only checks local file readiness.
- **Remove access** by quitting WorkCody and deleting the token file. Removing the package does not erase user configuration. Do not share this operator credential with teammates. The Linux client never uses it for custom servers.

## Install on Apple Silicon

Open `WorkCody_0.1.2_aarch64.dmg`, drag WorkCody into Applications and choose **Replace** if prompted. Eject the disk image and launch the copy in Applications. This development build uses an ad hoc signature and has no Apple notarization. macOS may ask you to authorize Keychain access again.

The development Mac reads a generic password in the current user's login keychain. In **Keychain Access**, search for `app.workcody.relay` and check the account against the selected server and port. The optional command `/Applications/WorkCody.app/Contents/MacOS/workcody --check-hk` verifies login without starting a tunnel. The operator-only provisioning mode accepts a private input pipe and refuses to overwrite an existing record. There is no token export in the app.

## Link two T3 environments

A direct HTTPS endpoint or existing local loopback forward needs no WorkCody relay. New installations contain no credentials. The Hong Kong preset uses a pinned public certificate. Check and replace it when the certificate rotates. Custom relays require a certificate trusted by the OS.

For a developer's Mac to send tasks to their Orin over the optional Hong Kong relay, follow this order.

1. On Orin select **New Connection**, choose the receiving direction and select the private STCP tunnel. Confirm the detected T3 service. Pick a unique tunnel name and generate a random tunnel secret. Save these privately before starting. Keep WorkCody open on both devices.
2. On the Mac choose the sending direction and the same relay. Enter that tunnel name and secret. Start the visitor and use its local loopback address as the target.
3. On Orin review the permissions and generate a one-time pairing code in T3 Code or run `t3 pair`. Enter just the code in the Mac's pairing field. Use **Supervised** or **Read-only**. A directory choice does not isolate the filesystem. The initiating user's choice alone cannot enforce an owner-side policy.
4. Confirm the new link in T3 Code. Before delegating, check the target device, project path, revision, uncommitted changes or mounted share. Running FRPC alone does not confirm that the other device can execute a task.
5. For the opposite direction use separate tunnel details and repeat the authorization. **Stop Tunnel** stops that forward. **Unlink Machine** removes the outbound T3 Link. If the receiver is unavailable, check **Sharing & access** on the receiving device to revoke its session. Other T3 routes may remain available.

The server token authorizes FRP login. The STCP secret connects one direction of a tunnel. T3 issues a separate single-use pairing code. Connecting a client does not require an SSH account on the relay. A team rollout still needs device-specific identities and server-side restrictions.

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

Keep the versions in `apps/desktop/package.json` and `apps/desktop/src-tauri/Cargo.toml` in sync and refresh both lockfiles. Tauri and the toolbar read the desktop package version. Use a stable semantic version such as `v0.1.2` or `0.1.2` for the GitHub release tag. Attach both installers and put the user-facing changes in the release description. The checker reads the latest published stable release. Drafts, prereleases, tags alone and commits to main do not announce an update.

## Verification

With the native toolchain on PATH and the matching FRP resources prepared, run these checks from `apps/desktop`.

```sh
npm run check
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --release --all-targets --all-features --manifest-path src-tauri/Cargo.toml -- -D warnings
```

Add `-- --include-ignored` to the test command only with a local T3 Code service and Codex installed. The optional `ui-check` build checks both directions at two window sizes without submitting a pairing or tunnel request. Normal builds exclude this driver.

```sh
# Linux ARM64, inside a graphical session
npm run linux -- --features ui-check
work=$(mktemp -d)
dpkg-deb -x src-tauri/target/release/bundle/deb/WorkCody_0.1.2_arm64.deb "$work"
"$work/usr/bin/workcody" --check-ui

# macOS
npm run mac -- --features ui-check
./src-tauri/target/release/bundle/macos/WorkCody.app/Contents/MacOS/workcody --check-ui
```

The macOS UI check above intentionally leaves a development bundle in the Tauri target directory. Finish with `./scripts/build-mac.sh` from the repository root to produce a clean distribution. To exercise release checks in a UI test build, set `WORKCODY_UI_RELEASE` for the test process. Use `public-missing` for an anonymous 404, or `cli-empty`, `cli-current` or `cli-update` for the expected result using the local GitHub CLI. Default UI checks skip GitHub.

## Scope

- The adapter targets T3 CLI 0.1.17 and checks local runtime metadata against the live environment ID. CLI changes can require updates. Pairing input goes through stdin.
- A detected Codex version only confirms the executable runs. Check account access in T3 Code.
- Normal shutdown stops managed tunnels. Local settings retain relay address and visitor port assignments. Reopening a tunnel requires its secret again. Network recovery while running depends on FRPC.
- Personal invitations, per-device relay authorization, team discovery, persistent resume, Git and SMB inspection, distribution signing and multi-device acceptance remain open.
- Reserve the complete directed cycle, independent revocation, parallel delegation, project checks and network-switch scenarios in `REQUIREMENTS.md` for three real machines. Do not simulate a third machine on two devices.
