#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: apply-next-infrastructure.sh <dev|prod> <identity|access|web> <approved-signature>}"
phase="${2:?Phase required}"
approved="${3:?Approved fingerprint required}"
output="${approved}.fresh"
bash scripts/preview-next-infrastructure.sh "$environment" "$phase" "$output"
node scripts/delivery.mjs compare-what-if "${output}.signature" "$approved"
az deployment group create --subscription "$AZURE_SUBSCRIPTION_ID" --resource-group "rg-afc-${environment}" \
  --template-file "${output}.template.json" --parameters "@${output}.parameters.json" \
  --mode Incremental --output none
