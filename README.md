# WorkCody 0.1.4

WorkCody helps people link T3 Code environments on Apple Silicon Macs and Ubuntu ARM64 desktops. The English UI shows live local readiness, outbound T3 links and managed FRP tunnels. Project selection, approvals, task delegation and results stay in T3 Code.

[Latest public release](https://github.com/xukongwanli/WorkCody/releases/latest) · [Changes in 0.1.4](releases/v0.1.4.md)

## Settings and updates

Open **Settings** at the bottom of the sidebar. Set the theme, initial screen, default connection direction and method, status refresh interval and preferred relay. Connection defaults apply to new forms. Start and stop tunnels explicitly. WorkCody monitors running tunnels even if you choose manual refresh for linked devices.

Click the toolbar version or choose **Settings → Updates**. On macOS, the **WorkCody** menu also offers **About WorkCody** and **Check for Updates…**.

- While open, WorkCody checks the latest public GitHub release in the background once per 24 hours by default. Select **Weekly** or **Manually** to change this. No GitHub account or CLI is required.
- **Update Available** shows the stable version and release notes. **Remind Me Later** pauses the badge for 24 hours. **Skip This Version** suppresses it for this release. A successful manual check shows the result again.
- **Download Update** downloads the matching ARM64 installer. WorkCody rechecks the release, compares the file size and SHA-256 digest with the public GitHub asset metadata and saves it to Downloads. It preserves a different file with the same name. If GitHub supplies no matching digest or installer, use **GitHub Releases** to review the available files.
- Integrity checking relies on GitHub metadata. Independent publisher signature verification is still pending. Quit WorkCody before installing manually. Quitting stops managed tunnels.
- If you are upgrading from 0.1.2, download the matching installer directly from GitHub.

## Hong Kong migration and diagnostics

The new **Hong Kong** preset uses `hk.relay.workcody.app:7000` with a dedicated pinned TLS certificate. The official relay is for controlled operator tests only. Personal invitations and separate device revocation are still in design. For everyday use without this access, choose Direct or a trusted custom relay.

Select the relay row in the sidebar or open **Settings → Relay Server**. **Credential** describes local storage. **Authentication** shows the last login result in this app session, with the time and duration. Changing the server or credential clears that result. **Active Tunnels** counts running tunnels. **Test Connection** opens a TLS control connection, attempts login, then disconnects without forwarding a port or creating a T3 link. If the test fails, check the reported step. A saved credential alone does not establish connectivity.

### Moving from 0.1.3

1. Keep the old server available and confirm the new operator credential works with `--check-hk` on both devices. Existing installs keep the selected relay. Custom servers keep their own settings. The old address and the new domain have separate credentials and TLS certificates.
2. Coordinate the switch with the other device. Stop all managed tunnels before switching servers. In **Relay Server**, select **Change → Use Hong Kong → Save Relay**, then **Test Connection**. Changing the selected relay leaves existing shortcuts on their saved servers.
3. Under **Saved Connections**, edit one shortcut and choose **Use selected relay**. To move all legacy Hong Kong shortcuts together, choose **Move Saved Connections** in the relay settings after a successful login. A conflict blocks the move. Visitor ports follow the logical Hong Kong relay, including ports still reserved after forgetting a shortcut. If a port is busy, close its other listener and retry.
4. Reconnect the receiver, then the sender with the original tunnel name and STCP secret. Confirm the original loopback address, T3 link, reachability and task result in T3 Code. Old and new servers cannot carry opposite ends of one tunnel. No pairing happens automatically.

On the first write of legacy settings WorkCody saves a credential-free `relay.pre-hk.json` beside `relay.json`. The directory is `~/Library/Application Support/app.workcody.desktop/` on macOS or `$XDG_CONFIG_HOME/app.workcody.desktop/` on Linux (default `~/.config/app.workcody.desktop/`). To roll back before the operator retires the old server, quit on both devices, preserve the newer file separately and copy the backup over `relay.json` before reopening. Keep the old credentials for this window. Restore the backup before downgrading to 0.1.3 because it cannot read the new Hong Kong reservation keys. The backup is never overwritten automatically.

### Recovery while open

FRPC retries an established tunnel with increasing delays. WorkCody shows **Reconnecting** and allows 90 seconds for recovery. It keeps the original visitor port and rechecks the receiver's T3 service. If the deadline expires, the local service changes, access is rejected or the certificate or port fails validation, check the error and choose **Retry**. Enter the shared secret again. Stopping the tunnel, removing its local credential or quitting ends automatic recovery.

## Devices and saved connections

Select a device card in **Connections** for its environment ID, access, transport, last contact and reported T3 version. The detail view separates the saved T3 link, current reachability and local tunnel status. A running tunnel alone cannot confirm that T3 answers. WorkCody identifies a managed visitor using the loopback port reserved for the selected relay. T3 sometimes omits the remote version or last contact time.

Use **Save Connection** in either STCP form or on a running tunnel. Saved entries store a label, tunnel name, direction and relay. The existing visitor port reservation is reused. A receiver always checks its current T3 service port. To reconnect, select the saved entry, review the relay and enter the STCP secret again. Reconnecting an existing T3 link does not automatically retry pairing.

**Edit** changes the shortcut for future starts. Changing a visitor's name or relay may require a new T3 address. **Forget** removes the shortcut while preserving the port reservation, running tunnel and link. **Stop Tunnel** and **Unlink Machine** remain separate actions. The STCP secret and one-time T3 code are never saved in a profile.

## Install on Ubuntu ARM64

Use the Ubuntu ARM64 desktop package. The build targets Ubuntu 22.04 with WebKitGTK 4.1. Run from the directory containing the downloaded package.

```sh
cd ~/Downloads
sudo apt install ./WorkCody_0.1.4_arm64.deb
```

Launch **WorkCody** from the application menu or run `workcody` in your graphical session as your normal user. Start T3 Code first. For a CLI-only T3 installation with no running service, run `t3 serve` in a separate terminal. WorkCody looks in `~/.local/bin` and `~/.t3/bin` as well as the desktop PATH. **Open T3 Code** on Linux opens the verified local service in your default browser. T3 may ask you to sign in or pair the browser separately.

For a direct T3 connection, skip the relay setup. For the Hong Kong development preset, the server owner can run the following commands as their own desktop user. Do not use sudo.

```sh
workcody --setup-hk
workcody --check-hk
```

- **Setup** prompts without echoing the input. Paste only the private FRP server token and press Enter. Existing token contents are replaced. Setup saves the file locally without contacting the relay. Do not put the token in a command, repository, shell variable or chat.
- **Storage** uses a plaintext file at `~/.config/workcody/hk.relay.workcody.app-7000.token`, or `$XDG_CONFIG_HOME/workcody/hk.relay.workcody.app-7000.token` when that variable names an absolute directory. Linux uses no keyring. WorkCody creates a private directory and requires a regular file owned by you with permissions `0600`. A single final newline is accepted. Processes running as your user or root can still read this file. Exclude it from shared backups.
- **Check** uses the bundled public certificate and FRPC to verify a control login, then disconnects. It creates no visitor, proxy or T3 Link. Refresh WorkCody after setup. The old `hk.token` is reserved for the legacy endpoint. Setup leaves it unchanged.
- **Remove access** by quitting WorkCody and deleting the token file. Removing the package does not erase user configuration. Do not share this operator credential with teammates. The Linux client never uses it for custom servers.

## Install on Apple Silicon

Open `WorkCody_0.1.4_aarch64.dmg`, drag WorkCody into Applications and choose **Replace** if prompted. Eject the disk image and launch the copy in Applications. This development build uses an ad hoc signature and has no Apple notarization. If macOS blocks the first launch, verify the installer source and SHA-256 first. Follow [Apple’s first-open guidance](https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unknown-developer-mh40616/mac) and use **System Settings → Privacy & Security → Open Anyway** only for a build you trust. macOS may ask you to authorize Keychain access again.

The development Mac reads a generic password in the current user's login keychain. In **Keychain Access**, search for `app.workcody.relay` and check the account against the selected server and port. The optional command `/Applications/WorkCody.app/Contents/MacOS/workcody --check-hk` verifies login without starting a tunnel. The operator-only provisioning mode accepts a private input pipe and refuses to overwrite an existing record. There is no token export in the app.

## Link two T3 environments

A direct HTTPS endpoint or existing local loopback forward needs no WorkCody relay. New installations contain no credentials. The Hong Kong preset uses a pinned public certificate. Check and replace it when the certificate rotates. Custom relays require a certificate trusted by the OS.

To send tasks from a Mac to an Ubuntu ARM64 desktop over the optional Hong Kong relay, follow these steps.

1. On the Ubuntu desktop, select **New Connection**, choose the receiving direction and select the private STCP tunnel. Confirm the detected T3 service. Pick a unique tunnel name and generate a random tunnel secret. Save these privately before starting. Keep WorkCody open on both devices.
2. On the Mac choose the sending direction and the same relay. Enter that tunnel name and secret. Start the visitor and use its local loopback address as the target.
3. On the Ubuntu desktop, review the permissions and generate a one-time pairing code in T3 Code or run `t3 pair`. Enter just the code in the Mac's pairing field. Use **Supervised** or **Read-only**. A directory choice does not isolate the filesystem. The initiating user's choice alone cannot enforce an owner-side policy.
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

On an Apple Silicon Mac with Docker Desktop running, use the following command in the repository root. It updates the desktop package, Rust package and both lockfiles to the given stable version. Omit the argument to rebuild the current version.

```sh
./scripts/prepare-release.sh 0.1.4
```

The script runs the frontend, Rust and WebView checks on both platforms, builds the DMG locally and builds the DEB in an Ubuntu ARM64 container. Docker caches the builder image, Cargo registry, Rust target and npm downloads. The container receives an explicit list of build inputs. It has no mount of your home directory. The script leaves installed apps alone and makes no Git changes beyond working-tree file edits.

Review `artifacts/release-v0.1.4/Release-notes.md`. This comes from `releases/v0.1.4.md` or a template if the source file is absent. Create a stable GitHub release tagged `v0.1.4` from your intended commit and paste the notes into the description. Upload both installers and `SHA256SUMS.txt` from the release's `assets/` directory. Mark the release as latest. Publishing is a manual step.

## Verification

With the native toolchain on PATH and the matching FRP resources prepared, run these checks from `apps/desktop`.

```sh
npm test
npm run check
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --release --all-targets --all-features --manifest-path src-tauri/Cargo.toml -- -D warnings
```

Three Rust tests are opt-in. Run `tests::local_installation_responds` with a live local T3 service and Codex, and `updates::tests::public_download` with network access. The download test saves a real release installer in a temporary directory. For `relay::loopback`, set `WORKCODY_TEST_FRPS` to the absolute path of the matching FRPS 0.72.1 binary with OpenSSL 3 on PATH. It runs an ephemeral loopback server to check certificate rejection, reconnection, port reuse and revoked login. Pass the test name and `-- --ignored` to the cargo test command.

The optional UI test uses an isolated WebView and temporary configuration, with a static display fixture for a disconnected device. It checks the device card, detail view, relay diagnostics without a credential, settings, both directions and saved connection controls at two window sizes without pairing or starting a tunnel. Normal builds exclude the test driver.

```sh
# Linux ARM64, inside a graphical session
npm run linux -- --features ui-check
work=$(mktemp -d)
dpkg-deb -x src-tauri/target/release/bundle/deb/WorkCody_0.1.4_arm64.deb "$work"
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
- Personal invitations, per-device relay authorization, team discovery, persistent resume, Git and SMB inspection, distribution signing and multi-device acceptance remain open.
- Reserve the complete directed cycle, independent revocation, parallel delegation, project checks and network-switch scenarios for three real machines. Do not simulate a third machine on two devices.
