#!/usr/bin/env bash
# Small-server setup (Oracle Always Free AMD micro, 1 GB): only the live API, in Docker, using the
# Neon database. No Postgres or preview server here. The app image is built on GitHub and copied in.
#   sudo bash setup-lite.sh
set -euo pipefail
cd "$(dirname "$0")"; source ./server.conf
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== Swap (2 GB) so 1 GB of memory is enough"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
sysctl -q vm.swappiness=20; echo 'vm.swappiness=20' > /etc/sysctl.d/90-chessscout.conf

echo "== Packages"
apt-get update -y
apt-get install -y unattended-upgrades fail2ban ca-certificates curl gnupg jq iptables-persistent

echo "== Firewall: open 80 and 443"
for p in 80 443; do
  if ! iptables -C INPUT -p tcp --dport $p -m state --state NEW -j ACCEPT 2>/dev/null; then
    N=$(iptables -L INPUT --line-numbers -n | awk '/REJECT/{print $1; exit}')
    iptables -I INPUT "${N:-1}" -p tcp --dport $p -m state --state NEW -j ACCEPT
  fi
done
netfilter-persistent save

echo "== Docker"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release; echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update -y && apt-get install -y docker-ce docker-ce-cli containerd.io
fi
usermod -aG docker ubuntu
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
JSON
systemctl restart docker

echo "== Caddy (HTTPS for $API_DOMAIN)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<CADDY
$API_DOMAIN {
  encode zstd gzip
  reverse_proxy 127.0.0.1:$PROD_PORT {
    health_uri /api/healthz
    lb_try_duration 20s
  }
}
CADDY
systemctl reload caddy || systemctl restart caddy
mkdir -p /opt/chessscout && chown ubuntu:ubuntu /opt/chessscout
echo "Setup done."
