#!/usr/bin/env bash
# Runs the shajra.site Caddy block in Docker against a stand-in app and checks who gets what.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
tmp=$(mktemp -d)
name="shajra-routing-test-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

{
  printf '{\n\tadmin off\n}\n(common) {\n}\n:3000 {\n\trespond "APP"\n}\n'
  sed -e 's/^shajra\.site {/:8080 {/' -e 's/familytree:3000/localhost:3000/' deploy/shared-proxy/familytree.caddy
} > "$tmp/Caddyfile"

docker run -d --name "$name" -p 127.0.0.1::8080 \
  -v "$tmp/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -v "$PWD/shajra-landing:/etc/caddy/sites/shajra-landing:ro" caddy:2 >/dev/null
base="http://$(docker port "$name" 8080/tcp)"
for _ in $(seq 50); do curl -so /dev/null "$base/sign-in" && break; sleep 0.2; done

# check METHOD PATH COOKIE landing|app|asset CACHE_CONTROL
check() {
  local status cache got
  status=$(curl -s -X "$1" ${3:+-H "Cookie: $3"} -D "$tmp/h" -o "$tmp/b" -w '%{http_code}' "$base$2")
  cache=$(tr -d '\r' < "$tmp/h" | sed -n 's/^[Cc]ache-[Cc]ontrol: //p')
  if [[ $(cat "$tmp/b") == APP ]]; then got=app
  elif grep -q '<title>Shajra' "$tmp/b"; then got=landing
  else got=asset; fi
  if [[ "$status $got $cache" != "200 $4 $5" ]]; then
    echo "FAIL: $1 $2 [${3:-no cookie}]: got '$status $got $cache', want '200 $4 $5'"
    exit 1
  fi
}

private='private, no-store'
check GET  /                      ''                                      landing "$private"
check GET  /                      '__client_uat=0'                        landing "$private"
check GET  /                      'x__client_uat=1'                       landing "$private"
check GET  /                      '__client_uat=1700000000'               app     "$private"
check GET  /                      'a=b; __client_uat_AbC-1=1700000000'    app     "$private"
check GET  '/?__clerk_handshake=t' ''                                     app     "$private"
check GET  /                      '__client_uat=0; __clerk_handshake=t'   app     "$private"
check GET  /                      '__clerk_handshake_nonce=t'             app     "$private"
check POST /                      ''                                      app     "$private"
for asset in /styles.css /app.js /config.js /assets/brand/leaves/logo.svg; do
  check GET "$asset" '' asset no-cache
done
check GET  /sign-in               ''                                      app     "$private"
check GET  /logo/logo.svg         ''                                      app     "$private"
check GET  /_next/static/x        ''                                      app     ''
echo "PASS: routing"
