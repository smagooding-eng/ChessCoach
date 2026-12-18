#!/usr/bin/env bash
# On the big ARM server: accept the bridged traffic from the micro server (plain HTTP on port 80,
# only from inside Oracle's private network) and hand it to the live app.
set -euo pipefail
cd "$(dirname "$0")"; source ./server.conf
IP=$(hostname -I | awk '{print $1}')
F=/etc/caddy/Caddyfile
sed -i '/# bridge-start/,/# bridge-end/d' $F
cat >> $F <<CADDY
# bridge-start
http://$IP {
  @inside remote_ip 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16
  handle @inside {
    reverse_proxy 127.0.0.1:$PROD_PORT {
      header_up Host $API_DOMAIN
      header_up X-Forwarded-Proto https
      header_up X-Forwarded-For {http.request.header.X-Forwarded-For}
    }
  }
  respond 403
}
# bridge-end
CADDY
caddy validate --config $F --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy && echo "$IP"
