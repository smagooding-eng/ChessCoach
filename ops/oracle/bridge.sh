#!/usr/bin/env bash
# On the small (micro) server: send api.chessscout.net traffic to the big ARM server over Oracle's
# private network, so the move needs no DNS change. Undo with caddy-lite.sh.
#   sudo bash bridge.sh <arm-private-ip>
set -euo pipefail
cd "$(dirname "$0")"; source ./server.conf
T=${1:?usage: bridge.sh <arm-private-ip>}
cat > /etc/caddy/Caddyfile <<CADDY
{
  grace_period 5s
}
$API_DOMAIN {
  encode zstd gzip
  reverse_proxy http://$T:80 {
    header_up Host $API_DOMAIN
    header_up X-Bridge 1
    lb_try_duration 15s
  }
}
CADDY
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy && echo "Bridge on: traffic goes to the ARM server."
