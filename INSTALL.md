# Installation Guide — v0.2.5

## Scope

This is a **fresh installer**, not an upgrade package. It installs a separate deployment at `/opt/mesina-payment-gateway-v025`, using Compose project `mesina-payment-gateway-v025`, systemd unit `mesina-payment-gateway-v025.service`, and a new project-scoped PostgreSQL volume.

It does not attach, rename, migrate, overwrite, or delete either `mesina_payment_gateway_pgdata` or `mesina_payment_gateway_pgdata_v021`. It does not change the existing `/root/payment` deployment.

## Requirements

- Ubuntu 24.04
- Docker Engine and Docker Compose plugin
- NetBird connected, with IPv4 on interface `wt0`
- `jq`, `curl`, `openssl`, `iproute2`
- A free TCP port on the NetBird address (default 3088)

Install Docker if required:

```bash
sudo bash scripts/install-docker-ubuntu.sh
```

Install helper tools if required:

```bash
sudo apt update
sudo apt install -y jq curl openssl iproute2
```

Ensure NetBird is connected before continuing:

```bash
netbird status
ip -4 addr show wt0
```

## Fresh installation

Run from the extracted v0.2.5 directory:

```bash
sudo bash scripts/install-gateway.sh
```

The installer:

1. Refuses to overwrite `/opt/mesina-payment-gateway-v025` or its systemd unit.
2. Requires a connected NetBird interface and binds the app only to its `wt0` IPv4 address.
3. Asks for a free application port and Super Admin email/password.
4. Generates unique PostgreSQL, session, JWT, and device secrets.
5. Writes a root-only `.env` file.
6. Validates that app and database use the same configured PostgreSQL username/password.
7. Creates a new Compose-managed project volume; no hard-coded legacy volume name is used.
8. Starts the service and waits for the health endpoint.

The configured database name and role are both `mesina_payments`. Do not assume the PostgreSQL role is `postgres`.

## Verify

```bash
sudo systemctl status mesina-payment-gateway-v025
sudo docker compose -f /opt/mesina-payment-gateway-v025/docker-compose.yml --env-file /opt/mesina-payment-gateway-v025/.env ps
curl -fsS http://NETBIRD_IP:3088/api/health
```

Replace `NETBIRD_IP` and port with the values shown by the installer.

List database tables:

```bash
sudo docker compose -f /opt/mesina-payment-gateway-v025/docker-compose.yml --env-file /opt/mesina-payment-gateway-v025/.env exec db psql -U mesina_payments -d mesina_payments -c '\\dt'
```

## Logs and service control

```bash
sudo journalctl -u mesina-payment-gateway-v025 -n 100 --no-pager
sudo systemctl restart mesina-payment-gateway-v025
sudo systemctl stop mesina-payment-gateway-v025
```

## Data safety

Never use `docker compose down -v` for routine maintenance. This package does not include a volume deletion step. Back up PostgreSQL before any manual database maintenance. Keep `/opt/mesina-payment-gateway-v025/.env` private; it contains credentials and signing secrets.

## Existing deployment

If you are using the current `/root/payment` deployment, do not run this installer on that same server unless you intentionally want a second independent instance and choose a free port. This package is not an updater. Your existing containers and both existing volumes are left alone.
