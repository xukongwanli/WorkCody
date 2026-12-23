# WorkCody 0.1.1

WorkCody helps people link T3 Code environments on Apple Silicon Macs and Ubuntu ARM64 desktops, including Jetson AGX Orin. The English UI shows live local readiness, outbound T3 links and managed FRP tunnels. Project selection, approvals, task delegation and results stay in T3 Code.

## Install on Jetson Orin

Use the Ubuntu ARM64 desktop package. The build targets Ubuntu 22.04 with WebKitGTK 4.1. Run from the directory containing the downloaded package.

```sh
cd ~/Downloads
sudo apt install ./WorkCody_0.1.1_arm64.deb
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

Open `WorkCody_0.1.1_aarch64.dmg` and drag WorkCody into Applications, or open the locally built `dist/WorkCody.app`. This development build is ad hoc signed. It is not notarized. Rebuilding may prompt macOS to authorize Keychain access again.

The development Mac reads a generic password in the current user's login keychain. In **Keychain Access**, search for `app.workcody.relay` and check the account against the selected server and port. The optional command `./dist/WorkCody.app/Contents/MacOS/workcody --check-hk` verifies login without starting a tunnel. The operator-only provisioning mode accepts a private input pipe and refuses to overwrite an existing record. There is no token export in the app.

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
```

**Ubuntu 22.04 ARM64** requires the build dependencies below. These are unnecessary for installing the finished package. Build on the target architecture with a clean Linux working tree.

```sh
sudo apt update
sudo apt install build-essential curl ca-certificates file pkg-config libssl-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev patchelf
./scripts/build-linux.sh
```

The artifacts are written to `dist/`. To force a fresh download of the upstream helper, run `./scripts/prepare-frpc.sh` before building.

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
dpkg-deb -x src-tauri/target/release/bundle/deb/WorkCody_0.1.1_arm64.deb "$work"
"$work/usr/bin/workcody" --check-ui

# macOS
npm run mac -- --features ui-check
./src-tauri/target/release/bundle/macos/WorkCody.app/Contents/MacOS/workcody --check-ui
```

## Scope

- The adapter targets T3 CLI 0.1.17 and checks local runtime metadata against the live environment ID. CLI changes can require updates. Pairing input goes through stdin.
- A detected Codex version only confirms the executable runs. Check account access in T3 Code.
- Normal shutdown stops managed tunnels. Local settings retain relay address and visitor port assignments. Reopening a tunnel requires its secret again. Network recovery while running depends on FRPC.
- Personal invitations, per-device relay authorization, team discovery, persistent resume, Git and SMB inspection, distribution signing and multi-device acceptance remain open.
- Reserve the complete directed cycle, independent revocation, parallel delegation, project checks and network-switch scenarios in `REQUIREMENTS.md` for three real machines. Do not simulate a third machine on two devices.
