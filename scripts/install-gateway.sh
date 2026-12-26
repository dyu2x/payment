#!/usr/bin/env bash
set -euo pipefail
SOURCE_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="/opt/mesina-payment-gateway-v030"
SERVICE="mesina-payment-gateway-v030"
cd "$SOURCE_ROOT"
for cmd in docker netbird jq curl openssl ip ss; do
  command -v "$cmd" >/dev/null || { echo "Missing prerequisite: $cmd" >&2; exit 1; }
done
docker compose version >/dev/null
docker info >/dev/null 2>&1 || { echo 'Docker daemon is not running or current user cannot access it.' >&2; exit 1; }
[[ ! -e "$TARGET" ]] || { echo "$TARGET already exists. Refusing to overwrite it." >&2; exit 1; }
[[ ! -e "/etc/systemd/system/${SERVICE}.service" ]] || { echo "${SERVICE}.service already exists. Refusing to replace it." >&2; exit 1; }
NETBIRD_STATUS="$(netbird status 2>&1 || true)"
echo "$NETBIRD_STATUS" | grep -qi 'Connected' || { echo 'NetBird is not connected. Connect the VPN first.' >&2; exit 1; }
VPN_IP="$(ip -4 -o addr show dev wt0 | awk '{split($4,a,"/"); print a[1]; exit}')"
[[ -n "$VPN_IP" ]] || { echo 'No IPv4 address found on NetBird interface wt0.' >&2; exit 1; }
read -r -p 'Application port [3088]: ' APP_PORT
APP_PORT="${APP_PORT:-3088}"
[[ "$APP_PORT" =~ ^[0-9]+$ ]] && (( APP_PORT >= 1024 && APP_PORT <= 65535 )) || { echo 'Invalid TCP port.' >&2; exit 1; }
if ss -H -lnt "sport = :${APP_PORT}" | grep -q .; then
  echo "TCP port ${APP_PORT} is already in use. Choose a free port or install on a separate server." >&2
  exit 1
fi
read -r -p 'Super Admin email: ' ADMIN_EMAIL
[[ "$ADMIN_EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || { echo 'Enter a valid email address.' >&2; exit 1; }
read -r -s -p 'Initial Super Admin password (minimum 14 characters): ' ADMIN_PASSWORD; echo
[[ ${#ADMIN_PASSWORD} -ge 14 ]] || { echo 'Password must contain at least 14 characters.' >&2; exit 1; }
DB_PASSWORD="$(openssl rand -hex 32)"
SESSION_SECRET="$(openssl rand -hex 48)"
JWT_SECRET="$(openssl rand -hex 48)"
DEVICE_SECRET="$(openssl rand -hex 48)"
cleanup_secrets() { unset ADMIN_PASSWORD DB_PASSWORD SESSION_SECRET JWT_SECRET DEVICE_SECRET; }
trap cleanup_secrets EXIT
sudo install -d -m 0750 -o root -g root "$TARGET"
sudo cp -a "$SOURCE_ROOT/." "$TARGET/"
sudo chown -R root:root "$TARGET"
sudo tee "$TARGET/.env" >/dev/null <<ENV
APP_NAME=Payment Notification Gateway
APP_SUBTITLE=Payment Notification & Transaction Gateway
APP_BIND_ADDRESS=$VPN_IP
APP_PORT=$APP_PORT
APP_TIMEZONE=Asia/Manila
APP_LOCALE=en-PH
APP_CURRENCY=PHP
PUBLIC_URL=http://$VPN_IP:$APP_PORT
TRUST_PROXY=0
POSTGRES_DB=mesina_payments
POSTGRES_USER=mesina_payments
POSTGRES_PASSWORD=$DB_PASSWORD
JWT_SECRET=$JWT_SECRET
SESSION_SECRET=$SESSION_SECRET
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_INITIAL_PASSWORD=$ADMIN_PASSWORD
DEVICE_SHARED_SECRET=$DEVICE_SECRET
ENV
sudo chmod 600 "$TARGET/.env"
sudo chown root:root "$TARGET/.env"
# Validate the exact app/database credentials before creating any containers.
COMPOSE_JSON="$(sudo docker compose -f "$TARGET/docker-compose.yml" --env-file "$TARGET/.env" config --format json)"
printf '%s' "$COMPOSE_JSON" | jq -e '.services.app.environment.PGPASSWORD == .services.db.environment.POSTGRES_PASSWORD and .services.app.environment.POSTGRES_USER == .services.db.environment.POSTGRES_USER and (.services.app.environment.POSTGRES_PASSWORD | length >= 32)' >/dev/null || { echo 'Compose DB credential validation failed.' >&2; exit 1; }
# Confirm this package creates its own managed volume, not either legacy volume.
printf '%s' "$COMPOSE_JSON" | jq -e '.volumes.payment_pgdata.external != true and (.volumes.payment_pgdata.name | contains("v021") | not)' >/dev/null || { echo 'Fresh-volume isolation validation failed.' >&2; exit 1; }
sudo install -m 0644 "$TARGET/systemd/${SERVICE}.service" "/etc/systemd/system/${SERVICE}.service"
sudo systemctl daemon-reload
sudo systemctl enable --now "$SERVICE"
HEALTH_URL="http://$VPN_IP:$APP_PORT/api/health"
echo 'Waiting for application health...'
for attempt in $(seq 1 36); do
  if curl --connect-timeout 3 -fsS "$HEALTH_URL" >/tmp/mesina-payment-gateway-v030-health.json; then
    echo 'FRESH INSTALLATION SUCCESSFUL'
    cat /tmp/mesina-payment-gateway-v030-health.json; echo
    rm -f /tmp/mesina-payment-gateway-v030-health.json
    echo "Private URL: $HEALTH_URL"
    echo "Compose project: mesina-payment-gateway-v030"
    echo 'PostgreSQL user/database: mesina_payments / mesina_payments'
    echo 'PostgreSQL volume: project-scoped and newly created by Docker Compose.'
    echo 'The existing v0.2.1 and legacy volumes were not mounted, modified, or deleted.'
    exit 0
  fi
  sleep 5
done
echo 'ERROR: app did not become healthy. Logs:' >&2
sudo docker compose -f "$TARGET/docker-compose.yml" --env-file "$TARGET/.env" logs --tail=120 app db >&2 || true
exit 1
