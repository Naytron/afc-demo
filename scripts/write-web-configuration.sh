#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: write-web-configuration.sh <environment> [output-file]}"
output="${2:-src/afc-web/wwwroot/deployment-config.json}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

api_url="$(az appconfig kv show --name "afc-appconfig-${environment}" --auth-mode login \
  --key ApiBaseUrl --query value --output tsv)"
node scripts/delivery.mjs configuration "$api_url" "$output"
