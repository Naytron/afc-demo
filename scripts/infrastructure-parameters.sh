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
api_info="$(az containerapp list --resource-group "rg-afc-${environment}" \
  --query "[?name=='afc-api-${environment}'].{identity:identity}" --output json)"
api_principal="$(jq -r '.[0].identity.principalId // empty' <<< "$api_info")"
api_identity_id=""
api_identity_client_id=""
if [ -n "$api_principal" ] && ! jq -e \
  '.[0].identity.type == "SystemAssigned" and ((.[0].identity.userAssignedIdentities // {}) | length == 0)' \
  <<< "$api_info" > /dev/null; then
  echo "Existing API has additional identities; refusing identity migration." >&2
  exit 1
fi
if [ -z "$api_principal" ]; then
  if [ "$environment" != prod ]; then
    echo "Bootstrap the API managed identity before infrastructure preview." >&2
    exit 1
  fi
  identities="$(az identity list --resource-group "rg-afc-${environment}" \
    --query "[?name=='afc-api-${environment}'].{id:id,principalId:principalId,clientId:clientId}" --output json)"
  if ! jq -e 'length == 1 and (.[0].id | type == "string" and length > 0) and
    (.[0].principalId | type == "string" and length > 0) and
    (.[0].clientId | type == "string" and length > 0)' <<< "$identities" > /dev/null; then
    echo "Bootstrap the production API identity before infrastructure preview." >&2
    exit 1
  fi
  api_principal="$(jq -r '.[0].principalId' <<< "$identities")"
  api_identity_id="$(jq -r '.[0].id' <<< "$identities")"
  api_identity_client_id="$(jq -r '.[0].clientId' <<< "$identities")"
  if ! jq -e --arg identity "$api_identity_id" \
    'length == 0 or (.[0].identity.type == "UserAssigned" and
      (.[0].identity.userAssignedIdentities | type == "object" and length == 1 and
      any(keys[]; ascii_downcase == ($identity | ascii_downcase))))' \
    <<< "$api_info" > /dev/null; then
    echo "Existing API does not use the expected production identity; refusing identity migration." >&2
    exit 1
  fi
fi
workflow_principal="$(az identity show --name "afc-gh-${environment}" --resource-group "rg-afc-${environment}" \
  --query principalId --output tsv)"
test -n "$workflow_principal"
subscription_id="$(az account show --query id --output tsv)"
store_id="/subscriptions/${subscription_id}/resourceGroups/rg-afc-${environment}/providers/Microsoft.AppConfiguration/configurationStores/afc-appconfig-${environment}"

jq -n --arg owner "$RESOURCE_OWNER" --arg cost "$COST_CENTER" --arg image "$image" \
  --arg alerts "${ALERT_ACTION_GROUP_ID:-}" \
  --arg registry "$ACR_RESOURCE_ID" --arg server "${registry_name}.azurecr.io" --arg principal "$api_principal" \
  --arg identity "$api_identity_id" --arg client "$api_identity_client_id" \
  '{owner:{value:$owner},costCenter:{value:$cost},containerImage:{value:$image},
    acrResourceId:{value:$registry},acrLoginServer:{value:$server},apiPrincipalId:{value:$principal},
    apiIdentityId:{value:$identity},apiIdentityClientId:{value:$client},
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

# Adopt existing GUIDs only when the configuration store already exists.
stores="$(az appconfig list --resource-group "rg-afc-${environment}" \
  --query "[?name=='afc-appconfig-${environment}'].name" --output json)"
if ! jq -e 'type == "array" and length <= 1' <<< "$stores" > /dev/null; then
  echo "Configuration store discovery returned unexpected results." >&2
  exit 1
fi
if [ "$(jq length <<< "$stores")" -eq 1 ]; then
  adopt_assignment "$api_principal" "$store_id" "App Configuration Data Reader" apiConfigurationAssignmentName
  adopt_assignment "$workflow_principal" "$store_id" "App Configuration Data Owner" workflowConfigurationAssignmentName
fi
adopt_assignment "$api_principal" "$ACR_RESOURCE_ID" AcrPull registryAssignmentName
if [ -n "$api_identity_id" ] && ! jq -e '.registryAssignmentName.value | type == "string" and length > 0' "$output" > /dev/null; then
  echo "Approve and apply the production API registry-access phase before core infrastructure." >&2
  exit 1
fi
