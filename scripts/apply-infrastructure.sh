#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: apply-infrastructure.sh <dev|prod> <approved-preview>}"
approved="${2:?Approved preview required}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

bash scripts/preview-infrastructure.sh "$environment" "$(cat "${approved}.image")" "${approved}.fresh"
node scripts/delivery.mjs compare-what-if "${approved}.fresh.signature" "${approved}.signature"
az deployment group create --resource-group "rg-afc-${environment}" \
  --template-file "${approved}.fresh.template.json" --parameters "@${approved}.fresh.compiled-parameters.json" \
  --mode Incremental --output none
