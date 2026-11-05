#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: preview-infrastructure.sh <dev|prod> <candidate-image> <output>}"
candidate_image="${2:?Candidate image required}"
output="${3:?Output file required}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac
: "${ACR_RESOURCE_ID:?ACR_RESOURCE_ID required}"
: "${RESOURCE_OWNER:?RESOURCE_OWNER required}"
: "${COST_CENTER:?COST_CENTER required}"

# Preserve the deployed image during infrastructure changes; releases own image updates.
image="$(az containerapp list --resource-group "rg-afc-${environment}" \
  --query "[?name=='afc-api-${environment}'].properties.template.containers[0].image | [0]" --output tsv)"
image="${image:-$candidate_image}"
printf '%s' "$image" > "${output}.image"
bash scripts/infrastructure-parameters.sh "$environment" "$image" "${output}.parameters.json"
az deployment group what-if --resource-group "rg-afc-${environment}" \
  --template-file infra/main.bicep --parameters "infra/params.${environment}.bicepparam" \
  --parameters "@${output}.parameters.json" \
  --mode Incremental --no-pretty-print --output json > "$output"
node scripts/delivery.mjs what-if "$output"
