# v0.2.5 release notes

- Fresh-install package only; it does not upgrade or replace an existing deployment.
- Uses a unique Compose project (`mesina-payment-gateway-v025`).
- PostgreSQL volume is Compose-managed and project-scoped; no hard-coded v0.2.1 or legacy volume is reused.
- Installer refuses to overwrite its target directory or systemd unit and checks that the selected port is free.
- Uses the configured PostgreSQL role/database (`mesina_payments`) in health checks and app connection settings.
- Retains the v0.2.4 frontend/login-flow corrections.
- VPN-first: binds only to the NetBird `wt0` IPv4 address.

This installer requires a fresh target host or a free port on a host that already runs another deployment. It never removes Docker volumes.
