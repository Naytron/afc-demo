#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: write-web-configuration.sh <environment>}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

api_url="$(az appconfig kv show --name "afc-appconfig-${environment}" --auth-mode login \
  --key ApiBaseUrl --query value --output tsv)"
case "$api_url" in
  https://*/) ;;
  *) echo "ApiBaseUrl must be an HTTPS URL with a trailing slash." >&2; exit 1 ;;
esac

jq -n --arg api "$api_url" '{ApiBaseUrl: $api}' > src/afc-web/wwwroot/appsettings.Production.json
