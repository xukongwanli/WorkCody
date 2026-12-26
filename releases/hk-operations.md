# Hong Kong operator guide

## Controlled testing in 0.1.4

The initial deployment uses one FRPS 0.72.1 instance. The operator controls the server credential and provisions only their own test devices. Never distribute the FRP token, server key or SSH credentials to team members. A shared operator credential cannot revoke a single device independently. If it leaks, rotate it on the server, restart FRPS to end existing control sessions and provision the authorized test devices again. This interrupts every tunnel on the node. T3 link permissions have a separate lifecycle.

## First installation

Use a fresh dedicated Ubuntu x86_64 host with systemd 255, OpenSSL 3 and an A record for `hk.relay.workcody.app`. The server architecture is independent of the desktop builds. Restrict inbound TCP 7000 to test clients where possible. Keep the T3 service private. No user needs SSH for connecting with WorkCody.

1. Check DNS, the SSH host key and that TCP 7000 is free. Review [install-hk-relay.sh](../scripts/install-hk-relay.sh) and the upstream [FRPS example](https://github.com/fatedier/frp/blob/v0.72.1/conf/frps_full_example.toml). Transfer the script and the matching upstream `frp_0.72.1_linux_amd64.tar.gz` to the host. Run `sudo bash install-hk-relay.sh < frp_0.72.1_linux_amd64.tar.gz`. The script checks the archive digest and refuses to overwrite existing paths. It does not change DNS or firewall rules.
2. Verify `systemctl is-active workcody-frps` and the listener. The unit runs as a dynamic user. Systemd supplies the root-owned credentials from `/etc/workcody-frps/`. The service requires TLS and authenticated heartbeats and work connections. Proxy listeners bind to loopback. No dashboard is enabled.
3. Retrieve only the public `server.crt` via the verified administrator connection and compare the SHA-256 certificate fingerprint out of band. Put the verified public certificate in `apps/desktop/src-tauri/resources/hong-kong.crt`. Keep the old certificate in `hong-kong-legacy.crt` until retirement. A fresh installation generates a different pin. Plan client updates before rotation or expiry. This deployment's certificate expires 2027-12-26 UTC.
4. On the owner's Mac, pipe the new token directly from the authenticated administrator connection into the packaged `workcody --provision-hk` process without displaying it. Never use a shell variable, argument, clipboard, temporary file or shell tracing for this transfer. Provisioning verifies login before saving the new account and refuses to replace an existing one. On the owner's Ubuntu desktop, use the hidden prompt in `workcody --setup-hk`. Run `--check-hk` on each client using normal DNS. An internal server login does not cover client routing or cloud firewall rules.
5. Follow the [migration steps](../README.md#moving-from-013) in small batches. Verify a real task and result on the original T3 link. Record the migration owner, machines, network tests and recovery deadline separately. If the new node fails, restore both ends from backup during the agreed window.

## Retirement

The rollback deadline is **unset**. Keep the legacy service and its access available until the owner approves a date after both desktop platforms pass and every tunnel owner confirms migration. Notify users of older clients before the deadline. Check remaining sessions and outstanding offline devices, then obtain separate owner approval to stop the legacy service and revoke its credential. Retire old client pins and the IP preset in a subsequent update before releasing the old address. The installer and release build perform none of these operations.

## Per-device authorization design

For team rollout, an administrator would invite a named member with an expiring single-use invitation. Redemption binds a device-generated identity to that member and device, with an explicit list of permitted tunnels and directions. A server-side authorization component would issue short-lived credentials, verify the device and permitted operation on login and new proxy or visitor requests, and reject expired or revoked identities. Revoking a device must terminate its existing sessions, reject renewals and leave unrelated devices running. Record actor, device, action and timestamp only. Keep the STCP secret and T3 pairing code separate from enrollment. This design still requires implementation and independent-revocation testing.
