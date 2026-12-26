# Mesina Farms Payment Notification Gateway v0.3.0

Self-hosted, VPN-first payment notification review system. Designed to avoid paid system dependencies and to use personal payment accounts where the account holder is authorized.

## Personal-account directory
The Payment Accounts page stores labels, account holder, mobile/account identifier, bank/institution, type, notes and active status. It does **not** connect to the provider or authenticate into a wallet/bank. Never store PINs, OTPs, passwords, CVVs or banking credentials.

## Legal and security boundaries
- Use only accounts you own or are explicitly authorized to administer.
- Use official apps and documented, permitted APIs/integrations.
- Do not bypass security controls or automate transfers.
- Notifications are observations, not proof of settlement. Reconcile with official records before verification.
- Keep the gateway LAN/VPN-only; do not expose it publicly or open WAN ports.

## Install
See [INSTALL.md](INSTALL.md).
