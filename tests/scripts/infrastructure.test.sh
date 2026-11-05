#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/az" "$temp_dir/sleep" "$temp_dir/calls" "$temp_dir/plan.json" "$temp_dir/plan.json.image" "$temp_dir/plan.json.parameters.json" "$temp_dir/plan.json.fresh" "$temp_dir/plan.json.fresh.image" "$temp_dir/plan.json.fresh.parameters.json"; rmdir "$temp_dir"' EXIT
export AZ_TEST_LOG="$temp_dir/calls"
export ACR_RESOURCE_ID="/subscriptions/test/resourceGroups/platform/providers/Microsoft.ContainerRegistry/registries/registry"
export RESOURCE_OWNER="test-owner" COST_CENTER="test-cost"

cat > "$temp_dir/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$AZ_TEST_LOG"
case "$*" in
  "containerapp list "*".image "*) echo "registry.azurecr.io/afc-api@sha256:existing" ;;
  "containerapp list "*) echo "api-principal" ;;
  "identity show "*) echo "workflow-principal" ;;
  "account show "*) echo "test" ;;
  "containerapp show "*)
    printf '{"latest":"new","ready":"%s","image":"expected-image","mode":"Single","state":"Succeeded"}' "${API_READY:-new}" ;;
  "role assignment list "*)
    if [ "${DUPLICATE_ROLES:-false}" = true ]; then echo '["old-one","old-two"]'
    else echo '["existing-role-guid"]'; fi ;;
  "deployment group what-if "*)
    if [ "${PREVIEW_ERROR:-false}" = true ]; then exit 1; fi
    printf '{"status":"Succeeded","changes":[{"resourceId":"/subscriptions/test/resourceGroups/dev/providers/Microsoft.Web/staticSites/web","changeType":"Modify","delta":[{"path":"properties.sku","after":"%s"}]}]}' "${PLAN_SKU:-Free}" ;;
  "deployment group create "*) ;;
  *) echo "Unexpected az arguments: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$temp_dir/az"
printf '#!/usr/bin/env bash\nexit 0\n' > "$temp_dir/sleep"
chmod +x "$temp_dir/sleep"
export PATH="$temp_dir:$PATH"
cd "$root"

bash scripts/preview-infrastructure.sh dev registry.azurecr.io/afc-api@sha256:candidate "$temp_dir/plan.json"
test "$(cat "$temp_dir/plan.json.image")" = "registry.azurecr.io/afc-api@sha256:existing"
jq -e '.apiConfigurationAssignmentName.value == "existing-role-guid" and
  .workflowConfigurationAssignmentName.value == "existing-role-guid" and
  .registryAssignmentName.value == "existing-role-guid"' "$temp_dir/plan.json.parameters.json" > /dev/null
bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"
grep -q 'deployment group create .*--mode Incremental' "$AZ_TEST_LOG"

: > "$AZ_TEST_LOG"
if PLAN_SKU=Premium bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "Changed preview was applied without new approval." >&2; exit 1
fi
if grep -q 'deployment group create' "$AZ_TEST_LOG"; then
  echo "Changed plan reached deployment." >&2; exit 1
fi
if PREVIEW_ERROR=true bash scripts/apply-infrastructure.sh dev "$temp_dir/plan.json"; then
  echo "Failed preview was accepted." >&2; exit 1
fi
if DUPLICATE_ROLES=true bash scripts/preview-infrastructure.sh dev candidate "$temp_dir/plan.json"; then
  echo "Duplicate RBAC assignments were silently adopted." >&2; exit 1
fi
if bash scripts/preview-infrastructure.sh invalid candidate "$temp_dir/plan.json"; then
  echo "Invalid environment was accepted." >&2; exit 1
fi
bash scripts/wait-api.sh dev expected-image
if API_READY=old bash scripts/wait-api.sh dev expected-image; then
  echo "Old active revision was accepted." >&2; exit 1
fi
if bash scripts/wait-api.sh dev wrong-image; then
  echo "Wrong API image was accepted." >&2; exit 1
fi
echo "Infrastructure preview, approval and RBAC adoption tests passed."
