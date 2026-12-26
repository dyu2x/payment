#!/usr/bin/env bash
set -euo pipefail
node --check src/server.mjs
node --check public/app.js
bash -n scripts/*.sh
# Ensure the auth permission lookup matches the schema and account APIs are present.
grep -q 'p.permission_key AS key' src/server.mjs
grep -q 'permission_key TEXT NOT NULL' scripts/001_init.sql
grep -q "CREATE TABLE IF NOT EXISTS payment_accounts" scripts/001_init.sql
grep -q "accounts.manage" scripts/001_init.sql
grep -q 'id="accounts"' public/index.html
grep -q 'id="bridge-help"' public/index.html
grep -q 'v=0.3.0' public/index.html
printf 'PASS: v0.3.0 source, schema, UI and shell syntax checks.\n'
