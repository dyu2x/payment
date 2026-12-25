# Mesina Farms Payment Notification Gateway v0.2.5

Fresh-install package for Ubuntu 24 with Docker Compose and NetBird. The app binds only to the NetBird `wt0` IPv4 address. PostgreSQL is internal to the Docker network.

## Install

1. Install Docker and Compose if needed: `sudo bash scripts/install-docker-ubuntu.sh`
2. Install/enrol NetBird and confirm `netbird status` reports Connected.
3. Install `jq` and `curl`: `sudo apt update && sudo apt install -y jq curl`
4. Run: `sudo bash scripts/install-gateway.sh`
5. Choose a free application port (default 3088) and create the Super Admin password when prompted.

The installer creates `/opt/mesina-payment-gateway-v025`, service `mesina-payment-gateway-v025`, and a new project-scoped PostgreSQL volume. It refuses to overwrite that path/service and refuses an occupied port. It does not remove or attach older volumes.

## Database access

Configured database: `mesina_payments`; configured role: `mesina_payments`. To list databases after installation:

```bash
sudo docker compose -f /opt/mesina-payment-gateway-v025/docker-compose.yml --env-file /opt/mesina-payment-gateway-v025/.env exec db psql -U mesina_payments -d mesina_payments -c '\dt'
```

## Operations

```bash
sudo systemctl status mesina-payment-gateway-v025
sudo journalctl -u mesina-payment-gateway-v025 -n 100 --no-pager
sudo docker compose -f /opt/mesina-payment-gateway-v025/docker-compose.yml --env-file /opt/mesina-payment-gateway-v025/.env ps
```

**Important:** This is a fresh installer, not an updater. Do not run it over an existing installation. It never runs `docker compose down -v` and never deletes volumes.
