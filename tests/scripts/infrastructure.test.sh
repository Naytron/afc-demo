#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/az" "$temp_dir/sleep" "$temp_dir/calls" "$temp_dir/prod.parameters.json" "$temp_dir/plan.json" "$temp_dir/plan.json.image" "$temp_dir/plan.json.signature" "$temp_dir/plan.json.parameters.json" "$temp_dir/plan.json.compiled.json" "$temp_dir/plan.json.template.json" "$temp_dir/plan.json.compiled-parameters.json" "$temp_dir/plan.json.fresh" "$temp_dir/plan.json.fresh.image" "$temp_dir/plan.json.fresh.signature" "$temp_dir/plan.json.fresh.parameters.json" "$temp_dir/plan.json.fresh.compiled.json" "$temp_dir/plan.json.fresh.template.json" "$temp_dir/plan.json.fresh.compiled-parameters.json"; rmdir "$temp_dir"' EXIT
export AZ_TEST_LOG="$temp_dir/calls"
export ACR_RESOURCE_ID="/subscriptions/test/resourceGroups/platform/providers/Microsoft.ContainerRegistry/registries/registry"
export RESOURCE_OWNER="test-owner" COST_CENTER="test-cost"
export ALERT_ACTION_GROUP_ID="/subscriptions/test/resourceGroups/platform/providers/Microsoft.Insights/actionGroups/alerts"

cat > "$temp_dir/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$AZ_TEST_LOG"
case "$*" in
  "containerapp list "*)
    env=dev
    if [[ "$*" == *"rg-afc-prod"* ]]; then env=prod; fi
    case "${API_STATE:-system}" in
      absent) echo '[]' ;;
      list-denied) exit 3 ;;
      duplicate) echo '["afc-api-prod","afc-api-prod"]' ;;
      multiple) printf '[]\n[]\n' ;;
      *) # A collection result can identify the app without returning its identity or template.
        if [[ "$*" == *"identity:identity"* ]]; then echo '[{"identity":null,"endpoints":null}]'
        elif [[ "$*" == *".name "* ]]; then printf '["afc-api-%s"]\n' "$env"
        fi ;;
    esac ;;
  "containerapp show "*"identity:identity"*)
    env=dev
    if [[ "$*" == *"rg-afc-prod"* ]]; then env=prod; fi
    app="afc-api-$env"
    [[ "$*" == *"--resource-group rg-afc-$env "* && "$*" == *"--name $app "* ]]
    case "${API_STATE:-system}" in
      absent|show-denied) exit 3 ;;
      empty) exit 0 ;;
      wrong-app) app="afc-web-next-$env"; identity='{"type":"SystemAssigned","principalId":"wrong-app-principal"}' ;;
      missing) identity=null ;;
      user) identity='{"type":"UserAssigned","userAssignedIdentities":{"/subscriptions/test/resourcegroups/rg-afc-prod/providers/microsoft.managedidentity/userassignedidentities/afc-api-prod":{}}}' ;;
      other) identity='{"type":"UserAssigned","userAssignedIdentities":{"/other":{}}}' ;;
      combined) identity='{"type":"SystemAssigned, UserAssigned","principalId":"api-principal","userAssignedIdentities":{"/other":{}}}' ;;
      *) identity="{\"type\":\"SystemAssigned\",\"principalId\":\"${API_PRINCIPAL-api-principal}\"}" ;;
    esac
    printf '{"name":"%s","identity":%s,"image":"%s","endpoints":["https://afc-appconfig-%s%s.azconfig.io"]}\n' \
      "$app" "$identity" "${API_IMAGE-registry.azurecr.io/afc-api@sha256:existing}" "$env" "${STORE_SUFFIX--v2}" ;;
  "identity show "*) echo "workflow-principal" ;;
  "identity list "*) echo '[{"id":"/subscriptions/test/resourceGroups/rg-afc-prod/providers/Microsoft.ManagedIdentity/userAssignedIdentities/afc-api-prod","principalId":"api-user-principal","clientId":"api-client"}]' ;;
  "appconfig list "*)
    env=dev
    if [[ "$*" == *"rg-afc-prod"* ]]; then env=prod; fi
    case "${CONFIG_STORE_STATE:-present}" in
      absent) echo '[]' ;;
      denied) exit 3 ;;
      legacy) printf '[{"name":"afc-appconfig-%s","sku":"Standard"}]' "$env" ;;
      *) printf '[{"name":"afc-appconfig-%s","sku":"Standard"},{"name":"afc-appconfig-%s-v2","sku":"Developer"}]' "$env" "$env" ;;
    esac ;;
  "account show "*"--query state "*) echo "${SUBSCRIPTION_STATE:-Enabled}" ;;
  "account show "*) echo "test" ;;
  "monitor action-group show "*) echo "${NOTIFICATIONS_ENABLED:-true}" ;;
  "consumption budget list "*) echo "${BUDGETS:-[]}" ;;
  "resource list "*) echo "${MONITORS:-[]}" ;;
  "bicep version"*) echo "Bicep CLI version test" ;;
  "bicep build-params "*) echo '{"templateJson":"{\"resources\":[{\"type\":\"Microsoft.Web/staticSites\"},{\"type\":\"Microsoft.Consumption/budgets\"},{\"type\":\"Microsoft.Consumption/budgets\"}]}","parametersJson":"{\"$schema\":\"https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#\",\"contentVersion\":\"1.0.0.0\",\"parameters\":{\"environment\":{\"value\":\"dev\"},\"owner\":{\"value\":\"default-owner\"}}}"}' ;;
  "containerapp show "*)
    printf '{"latest":"new","ready":"%s","image":"expected-image","mode":"Single","state":"Succeeded"}' "${API_READY:-new}" ;;
  "role assignment list "*)
    if [[ "${CONFIG_STORE_STATE:-present}" = absent && "$*" = *"Microsoft.AppConfiguration/configurationStores/"* ]]; then
      echo "ResourceNotFound" >&2; exit 3
    elif [[ "${MISSING_REGISTRY:-false}" = true && "$*" = *"--role AcrPull"* ]]; then echo '[]'
    elif [ "${DUPLICATE_ROLES:-false}" = true ]; then echo '["old-one","old-two"]'
    else echo '["existing-role-guid"]'; fi ;;
  "deployment group what-if "*)
    if [ "${PREVIEW_ERROR:-false}" = true ]; then exit 1; fi
    printf '{"status":"Succeeded","changes":[{"resourceId":"/subscriptions/test/resourceGroups/dev/providers/Microsoft.Consumption/budgets/actual","changeType":"Create"},{"resourceId":"/subscriptions/test/resourceGroups/dev/providers/Microsoft.Consumption/budgets/forecast","changeType":"NoChange"},{"resourceId":"/subscriptions/test/resourceGroups/dev/providers/Microsoft.Web/staticSites/web","changeType":"Modify","delta":[{"path":"properties.sku","after":"%s"}]}]}' "${PLAN_SKU:-Free}" ;;
  "deployment group create "*) ;;
  *) echo "Unexpected az arguments: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$temp_dir/az"
printf '#!/usr/bin/env bash\nexit 0\n' > "$temp_dir/sleep"
chmod +x "$temp_dir/sleep"
export PATH="$temp_dir:$PATH"
cd "$root"

for group in '' '/other' "${ALERT_ACTION_GROUP_ID/test/foreign}"; do
  if ALERT_ACTION_GROUP_ID="$group" bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"; then
    echo "Invalid notification group was accepted." >&2; exit 1
  fi
done
if NOTIFICATIONS_ENABLED=false bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"; then
  echo "Disabled notification group was accepted." >&2; exit 1
fi
BUDGETS='[{"timePeriod":{"startDate":"2026-01-01T00:00:00Z"}}]' \
  MONITORS='[{"name":"afc-configuration-availability-dev","type":"microsoft.insights/webtests"},{"name":"afc-configuration-unavailable-dev","type":"Microsoft.Insights/metricAlerts"}]' \
  bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"
jq -e '.budgetStartDate.value == "2026-01-01" and .manageLegacyAvailability.value == true' "$temp_dir/prod.parameters.json" >/dev/null
if MONITORS='[{"name":"afc-configuration-availability-dev","type":"Microsoft.Insights/webtests"}]' \
    bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"; then
  echo "Incomplete monitor adoption passed." >&2; exit 1
fi
STORE_SUFFIX='' CONFIG_STORE_STATE=legacy bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"
jq -e '.legacyConfigurationEndpoint.value == "https://afc-appconfig-dev.azconfig.io" and
  (has("apiConfigurationAssignmentName") | not)' "$temp_dir/prod.parameters.json" >/dev/null
if STORE_SUFFIX='' CONFIG_STORE_STATE=legacy CONFIGURATION_MIGRATION=verified bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"; then
  echo "Unprepared replacement accepted." >&2; exit 1
fi
STORE_SUFFIX='' CONFIGURATION_MIGRATION=verified bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"
jq -e '.legacyConfigurationEndpoint.value == ""' "$temp_dir/prod.parameters.json" >/dev/null
CONFIGURATION_MIGRATION=rollback bash scripts/infrastructure-parameters.sh dev candidate "$temp_dir/prod.parameters.json"
jq -e '.legacyConfigurationEndpoint.value == "https://afc-appconfig-dev.azconfig.io"' "$temp_dir/prod.parameters.json" >/dev/null

bash scripts/preview-infrastructure.sh dev registry.azurecr.io/afc-api@sha256:candidate "$temp_dir/plan.json"
grep -q 'deployment group what-if .*--validation-level Provider ' "$AZ_TEST_LOG"
test "$(cat "$temp_dir/plan.json.image")" = "registry.azurecr.io/afc-api@sha256:existing"
jq -e '.apiConfigurationAssignmentName.value == "existing-role-guid" and
  .workflowConfigurationAssignmentName.value == "existing-role-guid" and
  .registryAssignmentName.value == "existing-role-guid"' "$temp_dir/plan.json.parameters.json" > /dev/null
jq -e '.parameters.environment.value == "dev" and .parameters.owner.value == "test-owner" and
  .parameters.manageLegacyAvailability.value == false and
  .parameters.alertActionGroupId.value == env.ALERT_ACTION_GROUP_ID and
  .parameters.apiPrincipalId.value == "api-principal" and
  .parameters.registryAssignmentName.value == "existing-role-guid"' "$temp_dir/plan.json.compiled-parameters.json" > /dev/null
rm "$temp_dir/plan.json" "$temp_dir/plan.json.template.json" "$temp_dir/plan.json.compiled-parameters.json"
bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"
if grep -E 'deployment group (what-if|create).*\.bicepparam' "$AZ_TEST_LOG"; then
  echo "Deployment mixed bicepparam and JSON parameter files." >&2; exit 1
fi
grep -q 'deployment group create .*--mode Incremental' "$AZ_TEST_LOG"

: > "$AZ_TEST_LOG"
if PLAN_SKU=Premium bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "Changed preview was applied without new approval." >&2; exit 1
fi
if grep -q 'deployment group create' "$AZ_TEST_LOG"; then
  echo "Changed plan reached deployment." >&2; exit 1
fi
: > "$AZ_TEST_LOG"
if RESOURCE_OWNER=other-owner bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "Changed parameters were applied without new approval." >&2; exit 1
fi
if API_IMAGE=registry.azurecr.io/afc-api@sha256:changed bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "A new API image was ignored during the fresh preview." >&2; exit 1
fi
if grep -q 'deployment group create' "$AZ_TEST_LOG"; then
  echo "Changed parameters reached deployment." >&2; exit 1
fi
printf 'invalid\n' > "$temp_dir/plan.json.signature"
if bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "Invalid preview signature was accepted." >&2; exit 1
fi
if PREVIEW_ERROR=true bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "Failed preview was accepted." >&2; exit 1
fi
if DUPLICATE_ROLES=true bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json"; then
  echo "Duplicate RBAC assignments were silently adopted." >&2; exit 1
fi
if API_PRINCIPAL='' bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json"; then
  echo "Missing API identity was accepted." >&2; exit 1
fi
if API_STATE=absent bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json"; then
  echo "A missing dev API was allowed to bootstrap." >&2; exit 1
fi
: > "$AZ_TEST_LOG"
if SUBSCRIPTION_STATE=Disabled bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json"; then
  echo "Disabled subscription reached infrastructure preview." >&2; exit 1
fi
if grep -q 'containerapp ' "$AZ_TEST_LOG"; then
  echo "Disabled subscription was mistaken for an API identity issue." >&2; exit 1
fi
for state in list-denied duplicate multiple show-denied empty wrong-app missing; do
  if API_STATE="$state" bash scripts/preview-infrastructure.sh prod candidate "$temp_dir/plan.json"; then
    echo "Invalid API discovery ($state) allowed production bootstrap." >&2; exit 1
  fi
done
if API_STATE=user API_IMAGE='' bash scripts/preview-infrastructure.sh prod candidate "$temp_dir/plan.json"; then
  echo "Missing deployed image fell back to the bootstrap image." >&2; exit 1
fi
if grep -q 'deployment group' "$AZ_TEST_LOG"; then
  echo "Unverified API metadata reached a deployment operation." >&2; exit 1
fi
API_STATE=absent bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"
jq -e '.apiPrincipalId.value == "api-user-principal" and .apiIdentityClientId.value == "api-client" and
  (.apiIdentityId.value | endswith("/afc-api-prod"))' "$temp_dir/prod.parameters.json" > /dev/null
API_STATE=absent CONFIG_STORE_STATE=absent bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"
jq -e '(has("apiConfigurationAssignmentName") | not) and
  (has("workflowConfigurationAssignmentName") | not) and .registryAssignmentName.value == "existing-role-guid"' \
  "$temp_dir/prod.parameters.json" > /dev/null
if API_STATE=absent CONFIG_STORE_STATE=denied bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"; then
  echo "Failed configuration store discovery was silently ignored." >&2; exit 1
fi
API_STATE=user bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"
jq -e '.apiPrincipalId.value == "api-user-principal" and .apiIdentityClientId.value == "api-client" and
  .containerImage.value == "registry.azurecr.io/afc-api@sha256:existing"' "$temp_dir/prod.parameters.json" >/dev/null
if API_STATE=absent MISSING_REGISTRY=true bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"; then
  echo "Core deployment proceeded before API registry access." >&2; exit 1
fi
if API_STATE=other bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"; then
  echo "Unexpected existing API identity was migrated without review." >&2; exit 1
fi
if API_STATE=combined bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"; then
  echo "Additional API identities were removed without review." >&2; exit 1
fi
bash scripts/infrastructure-parameters.sh prod candidate "$temp_dir/prod.parameters.json"
jq -e '.apiPrincipalId.value == "api-principal" and .apiIdentityId.value == ""' "$temp_dir/prod.parameters.json" > /dev/null
API_STATE=absent bash scripts/preview-infrastructure.sh prod registry.azurecr.io/afc-api@sha256:candidate "$temp_dir/plan.json"
test "$(cat "$temp_dir/plan.json.image")" = "registry.azurecr.io/afc-api@sha256:candidate"
jq -e '.apiPrincipalId.value == "api-user-principal" and .apiIdentityClientId.value == "api-client"' \
  "$temp_dir/plan.json.parameters.json" > /dev/null
API_STATE=absent bash scripts/apply-infrastructure.sh prod "$temp_dir/plan.json"
if bash scripts/preview-infrastructure.sh invalid candidate "$temp_dir/plan.json"; then
  echo "Invalid environment was accepted." >&2; exit 1
fi
if bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json" Template; then
  echo "Weak template-only validation was accepted." >&2; exit 1
fi
bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json" ProviderNoRbac
grep -q 'deployment group what-if .*--validation-level ProviderNoRbac ' "$AZ_TEST_LOG"
bash scripts/wait-api.sh dev expected-image
bash scripts/wait-api.sh dev expected-image web-next
if bash scripts/wait-api.sh dev expected-image unrelated; then
  echo "Unsupported application component was accepted." >&2; exit 1
fi
if API_READY=old bash scripts/wait-api.sh dev expected-image; then
  echo "Old active revision was accepted." >&2; exit 1
fi
if bash scripts/wait-api.sh dev wrong-image; then
  echo "Wrong API image was accepted." >&2; exit 1
fi
echo "Infrastructure preview, approval and RBAC adoption tests passed."
