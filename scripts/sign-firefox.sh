#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_KEY="${WEB_EXT_API_KEY:-}"
API_SECRET="${WEB_EXT_API_SECRET:-}"

if [[ -z "$API_KEY" ]]; then
  read -r -p "Mozilla JWT issuer: " API_KEY
fi

if [[ -z "$API_SECRET" ]]; then
  read -r -s -p "Mozilla JWT secret: " API_SECRET
  printf '\n'
fi

if [[ -z "$API_KEY" || -z "$API_SECRET" ]]; then
  printf 'Mozilla API credentials are required.\n' >&2
  exit 1
fi

cd "$ROOT_DIR"
npm run build
WEB_EXT_API_KEY="$API_KEY" WEB_EXT_API_SECRET="$API_SECRET" \
  "$ROOT_DIR/node_modules/.bin/web-ext" sign \
  --source-dir dist/firefox \
  --artifacts-dir artifacts \
  --channel unlisted
