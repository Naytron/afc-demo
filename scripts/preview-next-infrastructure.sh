#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: preview-next-infrastructure.sh <dev|prod> <identity|access|web> <private-output>}"
phase="${2:?Phase required}"
output="${3:?Private output path required}"
case "$phase" in
  api-identity) template=infra/next-api-identity.bicep ;;
  api-access) template=infra/next-web-access.bicep ;;
  identity) template=infra/next-web-identity.bicep ;;
  access) template=infra/next-web-access.bicep ;;
  web) template=infra/next-web.bicep ;;
  *) echo "Invalid phase." >&2; exit 1 ;;
esac
bash scripts/next-infrastructure-parameters.sh "$environment" "$phase" "${output}.parameters.json"
az bicep build --file "$template" --stdout > "${output}.template.json"
az deployment group what-if --subscription "$AZURE_SUBSCRIPTION_ID" --resource-group "rg-afc-${environment}" \
  --template-file "${output}.template.json" --parameters "@${output}.parameters.json" \
  --mode Incremental --validation-level Provider --no-pretty-print --output json > "$output"
node scripts/delivery.mjs what-if "$output" "${output}.template.json" "${output}.parameters.json" "${output}.signature" \
  > "${output}.summary"
printf 'Preview fingerprint: %s\n' "$(cat "${output}.signature")"
