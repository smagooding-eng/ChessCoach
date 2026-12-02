#!/usr/bin/env bash
# Small server: Caddy config without active health checks. On the 1 GB micro a busy moment can
# make one health check time out, and Caddy would then refuse every request until the next one
# passes, which looks like the whole site being down. Slow beats down.
set -euo pipefail
cd "$(dirname "$0")"; source ./server.conf
cat > /etc/caddy/Caddyfile <<CADDY
{
  grace_period 5s
}
$API_DOMAIN {
  encode zstd gzip
  reverse_proxy 127.0.0.1:$PROD_PORT {
    lb_try_duration 15s
    lb_try_interval 500ms
    transport http {
      dial_timeout 5s
    }
  }
}
CADDY
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy && echo "Caddy updated (no health checks; reloaded without dropping connections)."
