#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: apply-infrastructure.sh <dev|prod> <approved-preview>}"
approved="${2:?Approved preview required}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

bash scripts/preview-infrastructure.sh "$environment" "$(cat "${approved}.image")" "${approved}.fresh"
node scripts/delivery.mjs what-if "${approved}.fresh" "$approved"
az deployment group create --resource-group "rg-afc-${environment}" \
  --template-file infra/main.bicep --parameters "infra/params.${environment}.bicepparam" \
  --parameters "@${approved}.fresh.parameters.json" \
  --mode Incremental --output none
