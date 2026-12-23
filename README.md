# WorkCody

WorkCody is a small English-language connection helper for T3 Code on Apple Silicon Macs. This development preview leaves project selection, approvals, delegation and results in T3 Code. The first screen reads real local state. No sample machines are added.

## Run on this Mac

Open `dist/WorkCody.app`. Start T3 Code and install its `t3` command. WorkCody also checks for the Codex CLI. A detected version confirms the executable runs. Account access and the ability to perform a task must be checked in T3 Code.

Use **New Connection** to choose which side you are on.

1. For **This Mac → Teammate**, get the target's approved HTTPS origin or an existing local forward and a one-time pairing code. Keep the origin separate from the code. Select **Supervised** or **Read-only**, then **Link Machine**.
2. For **Teammate → This Mac**, confirm the local T3 service, decide how your teammate will reach it and create a pairing code in T3 Code or with `t3 pair`. Verify who will use it and review the actual permissions before sharing privately. A pairing code is sensitive. The initiating user's selection alone does not enforce an owner-side policy. A project path does not isolate the filesystem.
3. For two-way work, repeat setup with directions reversed. Use **Open T3 Code** to delegate, review approvals and confirm the target device, project path, revision, uncommitted changes and mounted share.
4. **Stop Tunnel** stops forwarding for that tunnel. **Unlink Machine** removes a local outbound Link. If T3 cannot confirm remote termination, the owner should revoke the session in **Sharing & access** on the receiving machine. Check other available T3 routes separately.

## Optional relay

The Hong Kong development relay is a preset. Opening WorkCody does not log into FRP. A direct T3 link needs no relay. Custom relays require a matching system-trusted TLS certificate. The bundled public certificate is specific to the Hong Kong preset. Recheck and replace it on certificate rotation.

For STCP, the receiving owner picks a unique name and generates a random tunnel secret. The sender uses the same name, secret and relay. The sender's local visitor listens on loopback. Only the receiving machine's verified T3 loopback port may be forwarded. Each direction requires separate STCP details. Exchange the T3 code privately and separately. A running FRP process does not prove that the other end is ready or that a task can run.

The current Hong Kong instance uses a shared operator credential. The development Mac reads its own Keychain entry for the exact relay. Never distribute this credential to other members. A fresh installation has no relay credentials. The following local diagnostic signs in with the saved credential and immediately disconnects without opening any tunnel.

```sh
./dist/WorkCody.app/Contents/MacOS/workcody --check-hk
```

The operator-only provisioning mode accepts a private pipe, checks login before creating a new Keychain item, and refuses to overwrite an existing one. There is no UI to export it. Remove the matching `app.workcody.relay` item in Keychain Access to forget access on this Mac. The ad hoc signature may cause macOS to request access again after a rebuild.

## Build and verify

Use Node 22.12+ or 24, npm, a current stable Rust toolchain, and Apple Command Line Tools. Run from the project root.

```sh
./scripts/build-mac.sh
```

The build script uses a local Rust installation under `.tools` if present. It downloads FRPC 0.72.1 for macOS arm64 from the upstream release when needed and checks the pinned SHA-256 before packaging. The bundle contains the FRP license. The app is signed locally for development. Distribution signing and notarization are pending.

For development on a Mac using the project-local toolchain, first set `CARGO_HOME` and `RUSTUP_HOME` to absolute paths under this project. Omit these exports with a global Rust installation.

```sh
export CARGO_HOME="$PWD/.tools/cargo" RUSTUP_HOME="$PWD/.tools/rustup"
export PATH="$CARGO_HOME/bin:$PATH"
cd apps/desktop
npm run check
cargo test --release --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --release --all-targets --all-features --manifest-path src-tauri/Cargo.toml -- -D warnings
```

With a running local T3 installation, add `-- --include-ignored` to the test command to check local discovery. To exercise the real macOS webview, run the following from `apps/desktop`. The opt-in check opens both forms at two sizes and then exits. It submits no pairing or tunnel requests. The normal release build excludes this test driver.

```sh
npm run mac -- --features ui-check
./src-tauri/target/release/bundle/macos/WorkCody.app/Contents/MacOS/workcody --check-ui
```

## Scope and next steps

- `src/bridge.ts` defines the UI contract under `apps/desktop`. English UI copy is in `src/strings.ts`. Native error messages still need translation mapping before adding Chinese.
- The macOS adapter targets T3 CLI 0.1.17. It checks the live T3 descriptor against the local environment ID, reads outbound links with `t3 environment list --json`, and submits pairing input through a single stdin batch. Runtime metadata is version-dependent. A future T3 change may require updating the adapter.
- Quit stops managed tunnels during normal shutdown. Saved settings contain the selected address and visitor port assignments. Reopening a tunnel requires its secret again. Network recovery while running depends on FRPC. A changed T3 service port requires a new receive session.
- Personal invitations, individual relay identities, team discovery, owner-enforced policy, persistent resume, Git and SMB inspection, Linux packaging and multi-device acceptance remain open. A team rollout needs individual credentials and server-side restrictions.
- Reserve the directed cycle, reverse-only revocation, parallel delegation, real project checks and network-switch tests in `REQUIREMENTS.md` for three actual machines. Do not simulate the third machine on two devices.
