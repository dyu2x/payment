#!/usr/bin/env bash
set -euo pipefail
MANAGEMENT_URL="${NETBIRD_MANAGEMENT_URL:-https://vpn.connect.walang.work}"
if ! command -v netbird >/dev/null 2>&1; then
  curl -fsSL https://pkgs.netbird.io/install.sh | sh
fi
printf 'Create a dedicated, one-off setup key for this VM in NetBird Management.\n'
printf 'NetBird management URL: %s\n' "$MANAGEMENT_URL"
read -r -s -p 'Paste the one-time setup key (input hidden): ' SETUP_KEY
printf '\n'
[[ -n "$SETUP_KEY" ]] || { echo 'No setup key supplied.' >&2; exit 1; }
sudo netbird up --management-url "$MANAGEMENT_URL" --setup-key "$SETUP_KEY"
unset SETUP_KEY
sleep 3
sudo netbird status
ip -4 -o addr show dev wt0
