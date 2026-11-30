#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: preview-infrastructure.sh <dev|prod> <candidate-image> <output>}"
candidate_image="${2:?Candidate image required}"
output="${3:?Output file required}"
validation_level="${4:-Provider}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac
case "$validation_level" in
  Provider|ProviderNoRbac) ;;
  *) echo "Unsupported what-if validation level." >&2; exit 1 ;;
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
az bicep version
az bicep build-params --file "infra/params.${environment}.bicepparam" --stdout > "${output}.compiled.json"
jq '.templateJson | fromjson' "${output}.compiled.json" > "${output}.template.json"
jq --slurpfile overrides "${output}.parameters.json" \
  '.parametersJson | fromjson | .parameters += $overrides[0]' "${output}.compiled.json" > "${output}.compiled-parameters.json"
az deployment group what-if --resource-group "rg-afc-${environment}" \
  --template-file "${output}.template.json" --parameters "@${output}.compiled-parameters.json" \
  --mode Incremental --validation-level "$validation_level" --no-pretty-print --output json > "$output"
node scripts/delivery.mjs what-if "$output" "${output}.template.json" "${output}.compiled-parameters.json" "${output}.signature"
