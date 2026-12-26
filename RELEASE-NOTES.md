# Release notes — Mesina Payment Notification Gateway

## v0.3.0
- Added Super Admin-controlled personal payment account directory for GCash, Maya and banks.
- Supports multiple records, active/inactive status and audit logging.
- Added integration-status labels that explicitly distinguish saved metadata from a real connection or verified integration.
- Added legal-use, Android Bridge and CRM readiness guidance in the admin UI.
- Fixed `/api/auth/me` permission lookup to use `role_permissions.permission_key` (the deployed schema column), preventing the post-login 500 error.
- Preserved the rule that repeated Android notifications never establish settlement or automatically verify a transaction.

## Historical releases
The supplied v0.2.5 archive and available project notes identify v0.2.1, v0.2.2, v0.2.3, v0.2.4 and v0.2.5 as prior versions, but do not contain complete per-version change records. The About page lists those versions without inventing undocumented changes.

## Important limitations
This release does not implement provider-side GCash/Maya/bank APIs, bank reconciliation, Android device enrollment UI, CRM API connectivity, or payment initiation. Account records are metadata only. Use official provider/bank records and authorized integration methods.
