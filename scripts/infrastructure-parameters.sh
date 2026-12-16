#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Environment required}"
candidate_image="${2:?Image required}"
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
api_info="$(bash scripts/api-infrastructure-state.sh "$environment")"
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
image="$(jq -er --arg candidate "$candidate_image" '
  if length == 0 then $candidate
  elif (.[0].image | type == "string" and length > 0) then .[0].image
  else error("Cannot preserve the existing API image; refusing infrastructure preview") end' <<< "$api_info")"
workflow_principal="$(az identity show --name "afc-gh-${environment}" --resource-group "rg-afc-${environment}" \
  --query principalId --output tsv)"
test -n "$workflow_principal"
subscription_id="$(az account show --query id --output tsv)"
bash scripts/validate-action-group.sh "$subscription_id"
budgets="$(az consumption budget list --resource-group "rg-afc-$environment" \
  --query "[?name=='afc-actual-$environment' || name=='afc-forecast-$environment']" --output json)"
budget_start="$(jq -er --arg month "$(date -u +%Y-%m-01)" '
  if type != "array" then error("Invalid budget inventory")
  elif length == 0 then $month
  else map((.timePeriod.startDate // .properties.timePeriod.startDate)[:10]) | unique |
    if length == 1 and (.[0] | test("^[0-9]{4}-[0-9]{2}-01$")) then .[0]
    else error("Check existing monthly budget start dates") end
  end' <<< "$budgets")"
legacy="afc-appconfig-${environment}"
target="${legacy}-v2"
store_id="/subscriptions/${subscription_id}/resourceGroups/rg-afc-${environment}/providers/Microsoft.AppConfiguration/configurationStores/$target"
stores="$(az appconfig list --resource-group "rg-afc-${environment}" \
  --query "[?name=='$legacy' || name=='$target'].{name:name,sku:sku.name}" --output json)"
if ! jq -e --arg legacy "$legacy" --arg target "$target" '
  type == "array" and length == (unique_by(.name) | length) and
  all(.[]; (.name == $legacy and (.sku | ascii_downcase) == "standard") or
           (.name == $target and (.sku | ascii_downcase) == "developer"))' <<< "$stores" >/dev/null; then
  echo "Unexpected configuration store names or tiers; investigate before migration." >&2; exit 1
fi
has_store() { jq -e --arg name "$1" 'any(.[]; .name == $name)' <<< "$stores" >/dev/null; }
active="$(jq -er 'if length == 0 then "new" elif length == 1 and (.[0].endpoints | length) == 1
  then .[0].endpoints[0] else error("Cannot identify active configuration endpoint") end' <<< "$api_info")"
case "${active%/}" in
  "https://$legacy.azconfig.io") has_store "$legacy" || { echo "Active Standard store missing." >&2; exit 1; } ;;
  "https://$target.azconfig.io") has_store "$target" || { echo "Active Developer store missing." >&2; exit 1; } ;;
  new) ;;
  *) echo "Unexpected active configuration endpoint." >&2; exit 1 ;;
esac
legacy_endpoint=""
case "${CONFIGURATION_MIGRATION:-preserve}" in
  preserve)
    if [[ "${active%/}" == "https://$legacy.azconfig.io" ]] || { [ "$active" = new ] && has_store "$legacy"; }; then
      legacy_endpoint="https://$legacy.azconfig.io"
    fi ;;
  verified)
    has_store "$target" || { echo "Prepare and verify the replacement before cutover." >&2; exit 1; } ;;
  rollback)
    has_store "$legacy" || { echo "Cannot roll back without the original store." >&2; exit 1; }
    legacy_endpoint="https://$legacy.azconfig.io" ;;
  *) echo "Invalid CONFIGURATION_MIGRATION mode." >&2; exit 1 ;;
esac

legacy_monitor="$(bash scripts/legacy-availability.sh "$environment" configuration)"
jq -n --arg owner "$RESOURCE_OWNER" --arg cost "$COST_CENTER" --arg image "$image" \
  --argjson monitor "$legacy_monitor" \
  --arg alerts "$ALERT_ACTION_GROUP_ID" --arg start "$budget_start" --arg legacy "$legacy_endpoint" \
  --arg registry "$ACR_RESOURCE_ID" --arg server "${registry_name}.azurecr.io" --arg principal "$api_principal" \
  --arg identity "$api_identity_id" --arg client "$api_identity_client_id" \
  '{owner:{value:$owner},costCenter:{value:$cost},containerImage:{value:$image},
    acrResourceId:{value:$registry},acrLoginServer:{value:$server},apiPrincipalId:{value:$principal},
    apiIdentityId:{value:$identity},apiIdentityClientId:{value:$client},
    manageLegacyAvailability:{value:$monitor},budgetStartDate:{value:$start},
    legacyConfigurationEndpoint:{value:$legacy},alertActionGroupId:{value:$alerts}}' > "$output"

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
if has_store "$target"; then
  adopt_assignment "$api_principal" "$store_id" "App Configuration Data Reader" apiConfigurationAssignmentName
  adopt_assignment "$workflow_principal" "$store_id" "App Configuration Data Owner" workflowConfigurationAssignmentName
fi
if [ "${CONFIGURATION_MIGRATION:-}" = verified ] && ! jq -e \
  '.apiConfigurationAssignmentName.value and .workflowConfigurationAssignmentName.value' "$output" >/dev/null; then
  echo "Verify both replacement role assignments before cutover." >&2; exit 1
fi
adopt_assignment "$api_principal" "$ACR_RESOURCE_ID" AcrPull registryAssignmentName
if [ -n "$api_identity_id" ] && ! jq -e '.registryAssignmentName.value | type == "string" and length > 0' "$output" > /dev/null; then
  echo "Approve and apply the production API registry-access phase before core infrastructure." >&2
  exit 1
fi
