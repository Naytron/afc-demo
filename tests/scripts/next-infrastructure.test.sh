#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/az" "$temp_dir/calls" "$temp_dir/parameters.json" "$temp_dir/plan" "$temp_dir/plan.signature" "$temp_dir/plan.parameters.json" "$temp_dir/plan.template.json" "$temp_dir/plan.summary" "$temp_dir/plan.signature.fresh" "$temp_dir/plan.signature.fresh.signature" "$temp_dir/plan.signature.fresh.parameters.json" "$temp_dir/plan.signature.fresh.template.json" "$temp_dir/plan.signature.fresh.summary"; rmdir "$temp_dir"' EXIT
export AZ_TEST_LOG="$temp_dir/calls"
export AZURE_SUBSCRIPTION_ID="test" RESOURCE_OWNER="test-owner" COST_CENTER="test-cost"
export ACR_RESOURCE_ID="/subscriptions/test/resourceGroups/platform/providers/Microsoft.ContainerRegistry/registries/registry"
export ALERT_ACTION_GROUP_ID="/subscriptions/test/resourceGroups/platform/providers/Microsoft.Insights/actionGroups/alerts"
export NEXT_WEB_IMAGE="registry.azurecr.io/afc-web-next@sha256:$(printf 'a%.0s' {1..64})"
cat > "$temp_dir/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$AZ_TEST_LOG"
case "$*" in
  "account show "*"--query state "*) echo "${SUBSCRIPTION_STATE:-Enabled}" ;;
  "monitor action-group show "*) echo true ;;
  "resource list "*) echo "${MONITORS:-[]}" ;;
  "identity list "*)
    if [ "${MISSING_IDENTITY:-false}" = true ]; then echo '[]'
    else echo '[{"id":"/identity/frontend","principalId":"frontend-principal"}]'; fi ;;
  "role assignment list "*) echo "${ROLE_NAMES:-[]}" ;;
  "containerapp list "*"afc-api-prod"*)
    if [ "${API_STATE:-absent}" = absent ]; then echo '[]'
    elif [[ "$*" == *"identity:identity"* ]]; then echo '[{"identity":null}]'
    else echo '["afc-api-prod"]'; fi ;;
  "containerapp show "*"identity:identity"*)
    [[ "$*" == *"--name afc-api-prod "* && "$*" == *"--resource-group rg-afc-prod "* ]]
    case "${API_STATE:-absent}" in
      absent|denied) exit 3 ;;
      user) echo '{"name":"afc-api-prod","identity":{"type":"UserAssigned","userAssignedIdentities":{"/subscriptions/test/resourcegroups/rg-afc-prod/providers/microsoft.managedidentity/userassignedidentities/afc-api-prod":{}}}}' ;;
      other) echo '{"name":"afc-api-prod","identity":{"type":"SystemAssigned","principalId":"old-principal"}}' ;;
    esac ;;
  "containerapp list "*) echo "${CURRENT_IMAGE:-}" ;;
  "containerapp show "*) echo 'afc-api-dev.example.eastus2.azurecontainerapps.io' ;;
  "bicep build "*) echo '{"resources":[{"type":"Microsoft.ManagedIdentity/userAssignedIdentities"}]}' ;;
  "deployment group what-if "*)
    if [ "${PREVIEW_ERROR:-false}" = true ]; then exit 1; fi
    printf '{"status":"Succeeded","changes":[{"resourceId":"/subscriptions/test/resourceGroups/dev/providers/Microsoft.ManagedIdentity/userAssignedIdentities/frontend","changeType":"Create","after":{"tags":{"owner":"%s"}}}]}' "${PLAN_OWNER:-test-owner}" ;;
  "deployment group create "*) ;;
  *) echo "Unexpected Azure command: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$temp_dir/az"
export PATH="$temp_dir:$PATH"
cd "$root"

bash scripts/next-infrastructure-parameters.sh dev identity "$temp_dir/parameters.json"
test ! -e "$AZ_TEST_LOG"
jq -e '.environment.value == "dev" and .owner.value == "test-owner"' "$temp_dir/parameters.json" >/dev/null
if MISSING_IDENTITY=true bash scripts/next-infrastructure-parameters.sh dev access "$temp_dir/parameters.json"; then
  echo "Unknown frontend identity reached registry preparation." >&2; exit 1
fi
bash scripts/next-infrastructure-parameters.sh dev access "$temp_dir/parameters.json"
jq -e '.frontendPrincipalId.value == "frontend-principal" and (has("registryAssignmentName") | not)' "$temp_dir/parameters.json" >/dev/null
ROLE_NAMES='["existing-assignment"]' bash scripts/next-infrastructure-parameters.sh dev access "$temp_dir/parameters.json"
jq -e '.registryAssignmentName.value == "existing-assignment"' "$temp_dir/parameters.json" >/dev/null
if ROLE_NAMES='["duplicate-one","duplicate-two"]' bash scripts/next-infrastructure-parameters.sh dev access "$temp_dir/parameters.json"; then
  echo "Duplicate role assignments were accepted." >&2; exit 1
fi
bash scripts/next-infrastructure-parameters.sh dev web "$temp_dir/parameters.json"
jq -e --arg image "$NEXT_WEB_IMAGE" '.webImage.value == $image and (.apiUrl.value | startswith("https://")) and .indexingEnabled.value == false and .manageLegacyAvailability.value == false' "$temp_dir/parameters.json" >/dev/null
MONITORS='[{"name":"afc-next-web-availability-dev","type":"Microsoft.Insights/webtests"},{"name":"afc-next-web-unavailable-dev","type":"Microsoft.Insights/metricAlerts"}]' \
  bash scripts/next-infrastructure-parameters.sh dev web "$temp_dir/parameters.json"
jq -e '.manageLegacyAvailability.value == true' "$temp_dir/parameters.json" >/dev/null
if ALERT_ACTION_GROUP_ID='' bash scripts/next-infrastructure-parameters.sh prod web "$temp_dir/parameters.json"; then
  echo "Production accepted a missing alert group." >&2; exit 1
fi
INDEXING_ENABLED=true bash scripts/next-infrastructure-parameters.sh prod web "$temp_dir/parameters.json"
jq -e '.indexingEnabled.value == true' "$temp_dir/parameters.json" >/dev/null
if INDEXING_ENABLED=invalid bash scripts/next-infrastructure-parameters.sh prod web "$temp_dir/parameters.json"; then
  echo "Invalid indexing flag was accepted." >&2; exit 1
fi
existing="${NEXT_WEB_IMAGE//@sha256:a/@sha256:b}"
CURRENT_IMAGE="$existing" bash scripts/next-infrastructure-parameters.sh dev web "$temp_dir/parameters.json"
jq -e --arg image "$existing" '.webImage.value == $image' "$temp_dir/parameters.json" >/dev/null
if CURRENT_IMAGE="foreign.azurecr.io/afc-web-next:latest" bash scripts/next-infrastructure-parameters.sh dev web "$temp_dir/parameters.json"; then
  echo "Mutable foreign image was accepted." >&2; exit 1
fi
if bash scripts/next-infrastructure-parameters.sh invalid identity "$temp_dir/parameters.json"; then
  echo "Invalid environment was accepted." >&2; exit 1
fi
bash scripts/next-infrastructure-parameters.sh prod api-identity "$temp_dir/parameters.json"
bash scripts/next-infrastructure-parameters.sh prod api-access "$temp_dir/parameters.json"
jq -e '.frontendPrincipalId.value == "frontend-principal"' "$temp_dir/parameters.json" >/dev/null
API_STATE=user bash scripts/next-infrastructure-parameters.sh prod api-identity "$temp_dir/parameters.json"
if API_STATE=denied bash scripts/next-infrastructure-parameters.sh prod api-access "$temp_dir/parameters.json"; then
  echo "Failed API read was treated as an empty environment." >&2; exit 1
fi
if API_STATE=other bash scripts/next-infrastructure-parameters.sh prod api-access "$temp_dir/parameters.json"; then
  echo "API identity bootstrap attempted to migrate an existing API." >&2; exit 1
fi
if bash scripts/next-infrastructure-parameters.sh dev api-identity "$temp_dir/parameters.json"; then
  echo "Production API bootstrap was allowed in dev." >&2; exit 1
fi
if grep -Ev -- '--subscription test' "$AZ_TEST_LOG"; then
  echo "Azure read omitted the explicit subscription." >&2; exit 1
fi
bash scripts/preview-next-infrastructure.sh dev identity "$temp_dir/plan"
grep -q 'deployment group what-if .*--validation-level Provider ' "$AZ_TEST_LOG"
bash scripts/apply-next-infrastructure.sh dev identity "$temp_dir/plan.signature"
grep -q 'deployment group create .*--subscription test .*--mode Incremental' "$AZ_TEST_LOG"
for changed in plan parameters failure; do
  : > "$AZ_TEST_LOG"
  case "$changed" in
    plan) export PLAN_OWNER=changed-owner ;;
    parameters) export RESOURCE_OWNER=changed-owner ;;
    failure) export PREVIEW_ERROR=true ;;
  esac
  if bash scripts/apply-next-infrastructure.sh dev identity "$temp_dir/plan.signature"; then
    echo "Unapproved or failed $changed preview was applied." >&2; exit 1
  fi
  if grep -q 'deployment group create' "$AZ_TEST_LOG"; then
    echo "Unapproved $changed changes reached deployment." >&2; exit 1
  fi
  unset PLAN_OWNER PREVIEW_ERROR
  export RESOURCE_OWNER=test-owner
done
echo "Next.js identity, registry adoption, image preservation and fresh approval passed (mocked Azure only)."
