#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
source .env
printf '%s\n' '=== NetBird ==='
netbird status
printf '%s\n' '=== wt0 address ==='
ip -4 -o addr show dev wt0
printf '%s\n' '=== configured bind ==='
echo "APP_BIND_ADDRESS=$APP_BIND_ADDRESS"
if ! ip -4 -o addr show dev wt0 | grep -q "$APP_BIND_ADDRESS/"; then echo 'FAIL: APP_BIND_ADDRESS is not assigned to wt0.' >&2; exit 1; fi
if [[ "$APP_BIND_ADDRESS" == '0.0.0.0' || "$APP_BIND_ADDRESS" == '127.0.0.1' ]]; then echo 'FAIL: bind address is not the NetBird interface IP.' >&2; exit 1; fi
printf '%s\n' '=== Docker published ports ==='
docker compose ps
ss -lntp | grep ':3088' || true
printf '%s\n' '=== Health check over VPN IP ==='
curl --connect-timeout 5 -fsS "http://${APP_BIND_ADDRESS}:3088/api/health"
printf '\n%s\n' '=== LAN exposure check ==='
LAN_IP="$(ip -4 -o addr show scope global | awk '$2!="wt0" {split($4,a,"/"); if(a[1] !~ /^100\./ && a[1] !~ /^127\./){print a[1];exit}}')"
if [[ -n "$LAN_IP" ]] && curl --connect-timeout 2 -fsS "http://${LAN_IP}:3088/api/health" >/dev/null 2>&1; then
  echo "FAIL: app also responds on LAN address $LAN_IP" >&2; exit 1
else
  echo 'PASS: no successful health response via detected LAN address.'
fi
echo 'NOTE: test from a separate unauthorized LAN/VPN device too; host-side checks cannot prove NetBird policy isolation.'
