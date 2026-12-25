#!/usr/bin/env bash
set -euo pipefail
BASE_URL="${1:-http://127.0.0.1:3088}"
printf 'Checking gateway UI at %s\n' "$BASE_URL"
html="$(curl -fsS "$BASE_URL/")"
grep -q 'style.css?v=0.2.5' <<<"$html"
grep -q 'app.js?v=0.2.5' <<<"$html"
curl -fsS "$BASE_URL/style.css?v=0.2.5" | grep -q 'grid-template-columns'
curl -fsS "$BASE_URL/app.js?v=0.2.5" | grep -q 'loginForm'
printf 'PASS: HTML references versioned CSS and JavaScript; both assets are served.\n'
