#!/usr/bin/env bash
# Build and (re)deploy the game to a local nginx container bound to this
# machine's Tailscale IP, so any device on the tailnet can play it:
#   http://<tailscale-ip>:8090/   (or http://<hostname>:8090/ with MagicDNS)
# If `tailscale serve` is permitted (sudo tailscale set --operator=$USER),
# it's also exposed over HTTPS at https://<host>.<tailnet>.ts.net:8443/.
set -euo pipefail
cd "$(dirname "$0")/.."
WWW="${BACKSTACK_WWW:-$HOME/srv/back-stack}"
PORT="${BACKSTACK_PORT:-8090}"
HTTPS_PORT="${BACKSTACK_HTTPS_PORT:-8443}"

npm run build
mkdir -p "$WWW"
rsync -a --delete dist/ "$WWW/"

TS_IP="$(tailscale ip -4 | head -n1)"
if ! docker ps --format '{{.Names}}' | grep -qx back-stack-web; then
  docker rm -f back-stack-web >/dev/null 2>&1 || true
  docker run -d --name back-stack-web --restart unless-stopped \
    -p 127.0.0.1:"$PORT":80 -p "$TS_IP":"$PORT":80 \
    -v "$WWW":/usr/share/nginx/html:ro \
    -v "$PWD/deploy/nginx.conf":/etc/nginx/conf.d/default.conf:ro \
    nginx:alpine >/dev/null
fi

HOST="$(tailscale status --json | python3 -c 'import json,sys;print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
echo "Deployed → http://$TS_IP:$PORT/  (http://${HOST%%.*}:$PORT/ via MagicDNS)"
if tailscale serve --bg --https="$HTTPS_PORT" http://127.0.0.1:"$PORT" >/dev/null 2>&1; then
  echo "HTTPS    → https://$HOST:$HTTPS_PORT/"
fi
