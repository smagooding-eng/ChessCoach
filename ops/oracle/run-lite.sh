#!/usr/bin/env bash
# Small server: load the image GitHub built (/tmp/api-image.tar.gz) and switch to it.
# If the new one doesn't answer its health check, the old one is put back.
set -euo pipefail
cd "$(dirname "$0")"; source ./server.conf
TAG=${1:?usage: run-lite.sh <tag>}
IMG=chessscout:prod-$TAG; NAME=chessscout-prod; ENVFILE=/opt/chessscout/prod.env
[ -f "$ENVFILE" ] || { echo "Missing $ENVFILE"; exit 1; }
gunzip -c /tmp/api-image.tar.gz | docker load -q >/dev/null && rm -f /tmp/api-image.tar.gz
OLD_IMG=$(docker inspect -f '{{.Config.Image}}' "$NAME" 2>/dev/null || true)
run() {
  docker run -d --name "$NAME" --restart unless-stopped --network host --env-file "$ENVFILE" -e PORT="$PROD_PORT" "$1" \
    node --max-old-space-size=420 --enable-source-maps artifacts/api-server/dist/index.mjs >/dev/null
}
healthy() { for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:$PROD_PORT/api/healthz" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
docker rm -f "$NAME" >/dev/null 2>&1 || true
run "$IMG"
if healthy; then
  echo "== Live server is up ($TAG)"
  docker images --format '{{.Repository}}:{{.Tag}} {{.CreatedAt}}' chessscout | sort -k2 -r | awk 'NR>2{print $1}' | xargs -r docker rmi >/dev/null 2>&1 || true
  docker image prune -f >/dev/null
else
  echo "!! didn't start; last log lines:"; docker logs --tail 40 "$NAME" 2>&1 | sed -E 's/postgres(ql)?:\/\/[^ ]+/postgres:\/\/***/g' || true
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  if [ -n "$OLD_IMG" ] && [ "$OLD_IMG" != "$IMG" ]; then run "$OLD_IMG"; healthy && echo "== Old version restored"; fi
  exit 1
fi
