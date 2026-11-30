#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/az" "$temp_dir/calls" "$temp_dir/parameters.json"; rmdir "$temp_dir"' EXIT
export AZ_TEST_LOG="$temp_dir/calls"
export AZURE_SUBSCRIPTION_ID="test" RESOURCE_OWNER="test-owner" COST_CENTER="test-cost"
export ACR_RESOURCE_ID="/subscriptions/test/resourceGroups/platform/providers/Microsoft.ContainerRegistry/registries/registry"
export NEXT_WEB_IMAGE="registry.azurecr.io/afc-web-next@sha256:$(printf 'a%.0s' {1..64})"
cat > "$temp_dir/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$AZ_TEST_LOG"
case "$*" in
  "identity list "*)
    if [ "${MISSING_IDENTITY:-false}" = true ]; then echo '[]'
    else echo '[{"id":"/identity/frontend","principalId":"frontend-principal"}]'; fi ;;
  "role assignment list "*) echo "${ROLE_NAMES:-[]}" ;;
  "containerapp list "*) echo "${CURRENT_IMAGE:-}" ;;
  "containerapp show "*) echo 'afc-api-dev.example.eastus2.azurecontainerapps.io' ;;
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
jq -e --arg image "$NEXT_WEB_IMAGE" '.webImage.value == $image and (.apiUrl.value | startswith("https://")) and .indexingEnabled.value == false' "$temp_dir/parameters.json" >/dev/null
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
if grep -Ev -- '--subscription test' "$AZ_TEST_LOG"; then
  echo "Azure read omitted the explicit subscription." >&2; exit 1
fi
echo "Next.js identity bootstrap, registry adoption and image preservation passed (mocked Azure only)."
