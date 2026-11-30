#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: next-infrastructure-parameters.sh <dev|prod> <identity|access|web> <output>}"
phase="${2:?Phase required}"
output="${3:?Output required}"
case "$environment" in dev|prod) ;; *) echo "Invalid environment." >&2; exit 1 ;; esac
case "$phase" in identity|access|web) ;; *) echo "Invalid Next.js infrastructure phase." >&2; exit 1 ;; esac
: "${AZURE_SUBSCRIPTION_ID:?Explicit AFC subscription required}"
: "${RESOURCE_OWNER:?RESOURCE_OWNER required}"
: "${COST_CENTER:?COST_CENTER required}"

parameters="$(jq -n --arg env "$environment" --arg owner "$RESOURCE_OWNER" --arg cost "$COST_CENTER" \
  '{environment:{value:$env},owner:{value:$owner},costCenter:{value:$cost}}')"
if [ "$phase" = identity ]; then
  printf '%s\n' "$parameters" > "$output"
  exit 0
fi
: "${ACR_RESOURCE_ID:?ACR_RESOURCE_ID required}"
if [[ ! "$ACR_RESOURCE_ID" =~ ^/subscriptions/[^/]+/resourceGroups/[^/]+/providers/Microsoft.ContainerRegistry/registries/[a-z0-9]+$ ]]; then
  echo "Invalid registry resource ID." >&2; exit 1
fi
identity="$(az identity list --subscription "$AZURE_SUBSCRIPTION_ID" --resource-group "rg-afc-${environment}" \
  --query "[?name=='afc-web-next-${environment}'].{id:id,principalId:principalId}" --output json)"
if ! jq -e 'length == 1 and (.[0].principalId | type == "string" and length > 0)' <<< "$identity" > /dev/null; then
  echo "Bootstrap the stable frontend identity through the protected approval path first." >&2; exit 1
fi
principal="$(jq -r '.[0].principalId' <<< "$identity")"
if [ "$phase" = access ]; then
  names="$(az role assignment list --subscription "$AZURE_SUBSCRIPTION_ID" --scope "$ACR_RESOURCE_ID" \
    --assignee-object-id "$principal" --role AcrPull --query '[].name' --output json)"
  if [ "$(jq length <<< "$names")" -gt 1 ]; then
    echo "Duplicate frontend registry assignments require ownership investigation." >&2; exit 1
  fi
  jq -n --arg principal "$principal" --arg registry "$ACR_RESOURCE_ID" --arg name "$(jq -r '.[0] // empty' <<< "$names")" \
    '{frontendPrincipalId:{value:$principal},acrResourceId:{value:$registry}} +
      (if $name == "" then {} else {registryAssignmentName:{value:$name}} end)' > "$output"
  exit 0
fi
registry="${ACR_RESOURCE_ID##*/}.azurecr.io"
: "${NEXT_WEB_IMAGE:?Immutable Next.js candidate digest required}"
case "${INDEXING_ENABLED:-false}" in
  true|false) ;;
  *) echo "INDEXING_ENABLED must be true or false." >&2; exit 1 ;;
esac
current="$(az containerapp list --subscription "$AZURE_SUBSCRIPTION_ID" --resource-group "rg-afc-${environment}" \
  --query "[?name=='afc-web-next-${environment}'].properties.template.containers[0].image | [0]" --output tsv)"
image="${current:-$NEXT_WEB_IMAGE}"
if [[ "$image" != "$registry/afc-web-next@sha256:"* ]] || [[ ! "${image##*@sha256:}" =~ ^[a-f0-9]{64}$ ]]; then
  echo "Frontend infrastructure requires a pinned image in the configured registry." >&2; exit 1
fi
fqdn="$(az containerapp show --subscription "$AZURE_SUBSCRIPTION_ID" --resource-group "rg-afc-${environment}" \
  --name "afc-api-${environment}" --query properties.configuration.ingress.fqdn --output tsv)"
if [[ ! "$fqdn" =~ ^[a-z0-9.-]+\.azurecontainerapps\.io$ ]]; then
  echo "The existing API must expose its generated HTTPS hostname." >&2; exit 1
fi
jq --arg image "$image" --arg registry "$registry" --arg api "https://${fqdn}" --arg alerts "${ALERT_ACTION_GROUP_ID:-}" \
  --argjson indexing "${INDEXING_ENABLED:-false}" \
  '. + {webImage:{value:$image},acrLoginServer:{value:$registry},apiUrl:{value:$api},alertActionGroupId:{value:$alerts},indexingEnabled:{value:$indexing}}' \
  <<< "$parameters" > "$output"
