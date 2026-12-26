#!/bin/bash
# First installation on a dedicated Ubuntu x86_64 host. Does not migrate,
# stop or overwrite the v0.1.4 installation. See releases/hk-operations.md.
set -euo pipefail
umask 077
test "$(uname -sm)" = "Linux x86_64"
test "$(id -u)" = 0
if [[ $# != 1 || ! "$1" =~ ^[0-9a-f]{64}$ ]]; then
  echo 'Pass the independently verified SHA-256 of workcody-frps, with the binary on stdin.' >&2
  exit 2
fi
base=/etc/workcody-guest
bin=/usr/local/lib/workcody-guest
unit=/etc/systemd/system/workcody-guest.service
for path in "$base" "$bin" "$unit" /var/lib/workcody-guest /etc/workcody-frps; do
  if [[ -e "$path" || -L "$path" ]]; then
    echo "Existing $path. Refusing to replace the installation." >&2
    exit 1
  fi
done
for port in 443 7000; do
  if [[ -n "$(ss -Hltn "sport = :$port")" ]]; then
    echo "TCP $port is already in use." >&2
    exit 1
  fi
done
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
cat > workcody-frps
printf '%s  workcody-frps\n' "$1" | sha256sum -c -
openssl req -new -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -days 365 -subj /CN=hk.relay.workcody.app -addext 'subjectAltName=DNS:hk.relay.workcody.app' \
  -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' \
  -keyout server.key -out server.crt
openssl rand -out instance.key 32
cat > workcody-guest.service <<'UNIT'
[Unit]
Description=WorkCody private STCP relay and Guest API
After=network.target
Conflicts=workcody-frps.service

[Service]
DynamicUser=yes
StateDirectory=workcody-guest
StateDirectoryMode=0700
UMask=0077
LoadCredential=server.crt:/etc/workcody-guest/server.crt
LoadCredential=server.key:/etc/workcody-guest/server.key
LoadCredential=instance.key:/etc/workcody-guest/instance.key
ExecStart=/usr/local/lib/workcody-guest/workcody-frps -host 0.0.0.0 -state /var/lib/workcody-guest -cert %d/server.crt -key %d/server.key -instance %d/instance.key
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
AmbientCapabilities=CAP_NET_BIND_SERVICE
LimitCORE=0
StandardOutput=null

[Install]
WantedBy=multi-user.target
UNIT
install -d -m 0755 "$bin"
install -m 0755 workcody-frps "$bin/"
systemd-analyze verify ./workcody-guest.service
install -d -m 0700 "$base"
install -m 0600 server.crt server.key instance.key "$base/"
install -m 0644 workcody-guest.service "$unit"
systemctl daemon-reload
systemctl enable --now workcody-guest.service
systemctl is-active workcody-guest.service
openssl x509 -in server.crt -noout -subject -dates -fingerprint -sha256
