# Installation — v0.3.0

This is a fresh-install package. It creates its own Compose project and PostgreSQL volume. Do not point it at an existing v0.2.x data volume. The SQL file is an initial schema script and is run only when PostgreSQL initializes an empty data directory.

1. Copy/extract this package to a new directory on the Ubuntu VM.
2. Copy `.env.example` to `.env`; set strong unique secrets and the correct private/VPN bind address and `PUBLIC_URL`. Do not reuse secrets from another deployment.
3. Run `chmod 600 .env`.
4. Run `docker compose up -d --build`.
5. Check `docker compose ps` and `curl http://127.0.0.1:3088/api/health` (adjust port/bind address).
6. Sign in using the Super Admin email/password configured in `.env`. Change the initial password after first login.
7. Open Payment Accounts and add personal accounts you own or are authorized to administer.

## No paid dependencies
The app and database are self-hosted. Docker, PostgreSQL and Node.js are open-source. This does not guarantee that your ISP, VPN, domain, electricity, mobile data or bank/e-wallet provider will never charge fees; those are outside the software. Avoid paid external payment gateways.

## Existing data safety
Never run `docker compose down -v`, `docker volume prune`, or delete an existing PostgreSQL volume as part of this install. For an existing v0.2.x installation, back up and plan a separate tested migration before changing deployments.

## Legal use
Use only personal accounts for which you are the owner or have explicit authorization. Use official provider apps and permitted integration channels. Do not collect or store PINs, OTPs, passwords, CVVs, or online-banking credentials. Do not bypass provider controls or initiate transfers through this notification system.

## Feature limitations
v0.3.0 adds account metadata only. Android device enrollment UI, CRM API connection, official provider API integrations, bank reconciliation and payment initiation are not included. The existing bridge ingest endpoint accepts authenticated device notifications; it is not a provider-certified integration. Verify every payment against authoritative provider/bank records.
