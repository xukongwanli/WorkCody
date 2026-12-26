# Hong Kong Guest relay operations · v0.1.5

This is a single-instance deployment for controlled testing. Building the desktop app does not switch the live relay. The existing shared-token service cannot issue Guest grants.

## What runs on the server

- One WorkCody build of FRPS 0.72.1 listens on TLS TCP 7000. The same process serves HTTPS `POST /v1/guest` on TCP 443. Both use the certificate for `hk.relay.workcody.app`. No public dashboard or mapped ports are required.
- The [FRP plugin API](https://gofrp.org/en/docs/features/common/server-plugin/) includes login and proxy callbacks. [FRPS 0.72.1](https://github.com/fatedier/frp/blob/v0.72.1/server/service.go) also accepts visitor streams and initializes control encryption inside the server. The [small patch](../apps/relay/frps.patch) selects a per-Guest FRP verifier and encryption key, binds work and visitor streams to that same authenticated TLS mux session and requires approval before registering a proxy. The desktop still uses upstream FRPC.
- A first claim supplies a device-generated 256-bit hex registration value. The instance derives a unique ID and a reproducible token with its private key. Retrying a claim with the same value recovers the same grant. The database holds IDs, deadlines, renewal counts, revocations, bans, tunnel owners and the admin audit. It never needs tunnel secrets or raw tokens. Protect the instance key separately from the database. Anyone with both can impersonate guests.
- The public ID in FRPC metadata selects a record. The server verifies the FRP token proof, assigns its own user and run ID, and requires authenticated work streams. The STCP namespace is global. The first authorized Proxy reserves a name, including old names, across disconnects and restarts. The server sets `allowUsers` to all authenticated visitors. The client leaves `serverUser` unset so a sender can generate an invitation before the receiver registers. Every visitor still needs the matching STCP secret. A new Guest identity cannot take over a name after the previous owner leaves.
- Grants last six hours. Renewal ordinals 1, 2 and 3 are idempotent. Each adds six hours to the later of server time and the current expiry. Expiry checks run every second and at admission. Expiry, revocation or a ban detaches the Guest's mux sessions and closes their data streams. A renewal after expiry requires manual reconnection. A fresh anonymous identity can register if local credentials are cleared.
- One process owns the state directory under an exclusive lock. Changes use atomic file replacement. The JSON store rewrites the ledger on mutation, so measure write cost, disk growth and registration volume before a wider rollout. There is no automatic abuse scoring or traffic limit. Use one instance key and one state directory per relay.

## Local verification and server build

Use Go 1.26 or newer, Python 3, patch, OpenSSL 3 and the packaged upstream FRPC. The build script verifies the pinned upstream Go module checksum, applies the patch in a temporary directory and leaves the module cache unchanged. Run at repository root.

```sh
./scripts/prepare-frpc.sh
./scripts/guest-relay.sh test
./scripts/guest-relay.sh build
# Apple Silicon. On Ubuntu ARM64 use linux-arm64 instead of darwin-arm64.
export WORKCODY_GUEST_FRPS="$PWD/artifacts/relay/darwin-arm64/workcody-frps"
cargo test --locked --release --manifest-path apps/desktop/src-tauri/Cargo.toml guest_pairing -- --ignored
GOOS=linux GOARCH=amd64 ./scripts/guest-relay.sh build
shasum -a 256 artifacts/relay/linux-amd64/workcody-frps
```

The Go tests use the race detector, a controllable clock and unmodified local FRPC processes. The opt-in Rust test needs `t3` on PATH. It creates two temporary T3 homes and services on loopback, claims two grants via HTTPS, pairs in both directions with different permissions, renews and stops one direction. No real user Keychain, T3 Link, provider task or public relay is required.

## Fresh installation

1. Use a dedicated Ubuntu x86_64 host with systemd 255 and OpenSSL 3. Restrict inbound TCP 443 and 7000 to the test network during validation. Verify the host key and DNS. Copy the [installer](../scripts/install-hk-relay.sh), the Linux binary and its FRP license by a trusted administrative channel. Compare the binary digest with the build machine.
2. On the fresh host run `sudo bash install-hk-relay.sh "$verified_sha256" < workcody-frps` with the verified lowercase hex digest. This script refuses an existing installation. It generates a private instance key and TLS identity, installs a separate dynamic-user service and starts it. It makes no DNS or firewall changes.
3. Check `systemctl is-active workcody-guest`, both listeners and the admin socket. Compare the certificate fingerprint out of band. Copy only the public certificate into `apps/desktop/src-tauri/resources/hong-kong.crt` before building clients for a fresh identity. The existing bundled certificate expires on 2027-12-26 UTC. Coordinate client updates before rotation.
4. Back up `/var/lib/workcody-guest/guests.json` and the keys in `/etc/workcody-guest/` separately using access-controlled storage. Preserve the newest authorization state on recovery. Restoring an old database can restore revoked access. Do not print tokens, invitations, passcodes or key material in diagnostics.

## Administrator actions

Use the private Unix socket locally as the operator. The directory is mode 0700. These endpoints are absent from the public API. List IDs, grants, session counts and audit records with the following command.

```sh
sudo curl --fail --unix-socket /var/lib/workcody-guest/admin.sock http://localhost/guests
```

Confirm the exact ID and the impact on all its current directions. To revoke a credential, use `revoke`. To ban the identity, use `ban`. Supply a short reason free of secrets. Both operations persist across restarts. A ban takes precedence over revocation and unused time. The example requires replacing the ID and reason.

```sh
sudo curl --fail --unix-socket /var/lib/workcody-guest/admin.sock \
  --data-binary '{"action":"ban","id":"REPLACE_WITH_64_HEX_ID","reason":"REPLACE_WITH_CASE_REFERENCE"}' \
  http://localhost/block
```

Check the audit result, failed login and closed streams for this ID. Verify unrelated traffic remains live. STCP does not revoke T3 permissions. Review those in T3 Code independently.

## Controlled switch and rollback

The installer intentionally handles a fresh machine only. On an existing node retain the current certificate and private key under operator control. Stage the new binary, a new independent instance key and the service on an isolated test network first. Preserve the old service and configuration offline. No client should inherit an old operator token.

Schedule an outage, restrict ingress and stop the old shared-token listener before enabling the new one. Check that only the new binary serves TCP 7000. Reject old logins, test TLS, claim and renew with two upgraded clients, verify reused ports and confirm real task results in each direction before opening ingress. If validation fails, close public ingress, stop the new service and restore the previous configuration only in the restricted operator network. Retain the Guest ledger for the next attempt. Never expose both authorization paths publicly. A production cutover and retirement require separate operational approval.
