#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Environment required}"
image="${2:?Image required}"
output="${3:?Output file required}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac
: "${ACR_RESOURCE_ID:?ACR_RESOURCE_ID required}"
: "${RESOURCE_OWNER:?RESOURCE_OWNER required}"
: "${COST_CENTER:?COST_CENTER required}"
if [[ ! "$ACR_RESOURCE_ID" =~ ^/subscriptions/[^/]+/resourceGroups/[^/]+/providers/Microsoft.ContainerRegistry/registries/[a-z0-9]+$ ]]; then
  echo "ACR_RESOURCE_ID must identify an Azure container registry." >&2
  exit 1
fi
registry_name="${ACR_RESOURCE_ID##*/}"
api_principal="$(az containerapp list --resource-group "rg-afc-${environment}" \
  --query "[?name=='afc-api-${environment}'].identity.principalId | [0]" --output tsv)"
if [ -z "$api_principal" ]; then
  echo "Bootstrap the API managed identity before infrastructure preview." >&2
  exit 1
fi
workflow_principal="$(az identity show --name "afc-gh-${environment}" --resource-group "rg-afc-${environment}" \
  --query principalId --output tsv)"
test -n "$workflow_principal"
subscription_id="$(az account show --query id --output tsv)"
store_id="/subscriptions/${subscription_id}/resourceGroups/rg-afc-${environment}/providers/Microsoft.AppConfiguration/configurationStores/afc-appconfig-${environment}"

jq -n --arg owner "$RESOURCE_OWNER" --arg cost "$COST_CENTER" --arg image "$image" \
  --arg alerts "${ALERT_ACTION_GROUP_ID:-}" \
  --arg registry "$ACR_RESOURCE_ID" --arg server "${registry_name}.azurecr.io" --arg principal "$api_principal" \
  '{owner:{value:$owner},costCenter:{value:$cost},containerImage:{value:$image},
    acrResourceId:{value:$registry},acrLoginServer:{value:$server},apiPrincipalId:{value:$principal},
    alertActionGroupId:{value:$alerts}}' > "$output"

adopt_assignment() {
  local principal="$1" scope="$2" role="$3" parameter="$4"
  if [ -z "$principal" ]; then return; fi
  local names name
  names="$(az role assignment list --scope "$scope" --assignee-object-id "$principal" \
    --role "$role" --query '[].name' --output json)"
  if [ "$(jq length <<< "$names")" -gt 1 ]; then
    echo "Multiple $role assignments at $scope; resolve ownership before deployment." >&2
    exit 1
  fi
  name="$(jq -r '.[0] // empty' <<< "$names")"
  if [ -n "$name" ]; then
    jq --arg key "$parameter" --arg value "$name" '. + {($key):{value:$value}}' "$output" > "${output}.tmp"
    mv "${output}.tmp" "$output"
  fi
}

# Adopt the existing CLI-created GUIDs instead of creating duplicate role assignments.
adopt_assignment "$api_principal" "$store_id" "App Configuration Data Reader" apiConfigurationAssignmentName
adopt_assignment "$workflow_principal" "$store_id" "App Configuration Data Owner" workflowConfigurationAssignmentName
adopt_assignment "$api_principal" "$ACR_RESOURCE_ID" AcrPull registryAssignmentName
