#!/bin/bash
# First install only, on a dedicated Ubuntu x86_64 host with systemd.
# Run as root, with the upstream Linux amd64 archive on stdin. No secrets
# leave the machine. Retrieve only server.crt for the desktop resources.
set -euo pipefail
umask 077
test "$(uname -sm)" = "Linux x86_64"
test "$(id -u)" = 0
base=/etc/workcody-frps
bin=/usr/local/lib/workcody
unit=/etc/systemd/system/workcody-frps.service
for path in "$base" "$bin" "$unit"; do
  if [[ -e "$path" || -L "$path" ]]; then
    echo "Existing $path. Refusing to replace the installation." >&2
    exit 1
  fi
done
if [[ -n "$(ss -Hltn 'sport = :7000')" ]]; then
  echo "TCP 7000 is already in use." >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
cat > frp.tar.gz
echo '2cd1ea94ad059d457d52a74a5346fa7807ed196187405e834f5547df20ee4394  frp.tar.gz' | sha256sum -c -
tar xzf frp.tar.gz --strip-components=1 frp_0.72.1_linux_amd64/{frps,LICENSE}
openssl req -new -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -days 365 -subj /CN=hk.relay.workcody.app -addext 'subjectAltName=DNS:hk.relay.workcody.app' \
  -addext 'basicConstraints=critical,CA:FALSE' -addext 'extendedKeyUsage=serverAuth' \
  -keyout server.key -out server.crt
openssl rand -hex 32 | tr -d '\n' > relay.token
cat > frps.toml <<'CONFIG'
bindAddr = "0.0.0.0"
bindPort = 7000
proxyBindAddr = "127.0.0.1"
transport.tls.force = true
transport.tls.certFile = "/run/credentials/workcody-frps.service/server.crt"
transport.tls.keyFile = "/run/credentials/workcody-frps.service/server.key"
auth.method = "token"
auth.additionalScopes = ["HeartBeats", "NewWorkConns"]
auth.tokenSource.type = "file"
auth.tokenSource.file.path = "/run/credentials/workcody-frps.service/relay.token"
log.level = "error"
CONFIG
cat > workcody-frps.service <<'UNIT'
[Unit]
Description=WorkCody Hong Kong test relay
After=network.target

[Service]
DynamicUser=yes
LoadCredential=server.crt:/etc/workcody-frps/server.crt
LoadCredential=server.key:/etc/workcody-frps/server.key
LoadCredential=relay.token:/etc/workcody-frps/relay.token
ExecStartPre=/usr/local/lib/workcody/frps verify -c /usr/local/lib/workcody/frps.toml
ExecStart=/usr/local/lib/workcody/frps -c /usr/local/lib/workcody/frps.toml
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=
LimitCORE=0
StandardOutput=null
StandardError=null

[Install]
WantedBy=multi-user.target
UNIT
install -d -m 0755 "$bin"
install -m 0755 frps "$bin/"
install -m 0644 frps.toml LICENSE "$bin/"
systemd-analyze verify ./workcody-frps.service
install -d -m 0700 "$base"
install -m 0600 server.crt server.key relay.token "$base/"
install -m 0644 workcody-frps.service "$unit"
systemctl daemon-reload
systemctl enable --now workcody-frps.service
systemctl is-active workcody-frps.service
openssl x509 -in server.crt -noout -subject -dates -fingerprint -sha256
