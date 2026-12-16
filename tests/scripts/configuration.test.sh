#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/az" "$temp_dir/curl" "$temp_dir/calls" "$temp_dir/public.json"; rmdir "$temp_dir"' EXIT
export AZ_TEST_LOG="$temp_dir/calls"

cat > "$temp_dir/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$AZ_TEST_LOG"
case "$*" in
  "containerapp show "*"AppConfiguration__Endpoint"*)
    if [[ "$*" = *"afc-api-prod"* ]]; then echo "https://afc-appconfig-prod.azconfig.io"
    else echo "${CONFIG_ENDPOINT:-https://afc-appconfig-dev-v2.azconfig.io}"; fi ;;
  "appconfig show "*) echo "/subscriptions/test/stores/dev" ;;
  "appconfig kv list "*) echo '[
    {"key":"Authentication:Enabled","value":"true","label":null},
    {"key":"FootballData:Provider","value":"FootballDataOrg","label":null},
    {"key":".appconfig.featureflag/search","value":"enabled","label":null}
  ]' ;;
  "appconfig kv show "*) echo "${TEST_API_URL:-https://api.example.test/}" ;;
  "containerapp show "*) echo "api.example.test" ;;
  "cosmosdb list "*) echo "https://cosmos.example.test/" ;;
  "appconfig kv set "*|"appconfig feature "*) ;;
  *) echo "Unexpected az arguments: $*" >&2; exit 1 ;;
esac
MOCK
chmod +x "$temp_dir/az"
cat > "$temp_dir/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$AZ_TEST_LOG"
printf '{"issuer":"%s","authorization_endpoint":"https://tenant.ciamlogin.com/authorize","token_endpoint":"https://tenant.ciamlogin.com/token","jwks_uri":"https://tenant.ciamlogin.com/keys"}\n' "$OIDC_TEST_ISSUER"
MOCK
chmod +x "$temp_dir/curl"

PATH="$temp_dir:$PATH" bash "$root/scripts/configure-app-configuration.sh" rg-afc-dev dev
grep -q -- 'kv set --name afc-appconfig-dev-v2 ' "$AZ_TEST_LOG"
if CONFIG_ENDPOINT=https://other.azconfig.io PATH="$temp_dir:$PATH" bash "$root/scripts/configure-app-configuration.sh" rg-afc-dev dev; then
  echo "An unexpected configuration store was accepted." >&2; exit 1
fi
grep -q -- '--key Application:TestValue --value app-configuration-dev-ready' "$AZ_TEST_LOG"
grep -q -- '--key FootballData:ApiFootballBaseUrl --value https://v3.football.api-sports.io/' "$AZ_TEST_LOG"
grep -q -- '--key FootballData:Season --value 0' "$AZ_TEST_LOG"
grep -q -- '--key Authentication:Issuer --value ' "$AZ_TEST_LOG"
grep -q -- '--key ApiBaseUrl --value https://api.example.test/' "$AZ_TEST_LOG"
grep -q -- '--key Cosmos:Endpoint --value https://cosmos.example.test/' "$AZ_TEST_LOG"
if grep -Eq -- 'kv set .*--key (Authentication:Enabled|FootballData:Provider)|feature .*--feature search ' "$AZ_TEST_LOG"; then
  echo "Existing settings or feature flags were overwritten." >&2
  exit 1
fi
if PATH="$temp_dir:$PATH" bash "$root/scripts/configure-app-configuration.sh" rg-afc-dev invalid 2>/dev/null; then
  echo "Invalid environment was accepted." >&2
  exit 1
fi

PATH="$temp_dir:$PATH" bash "$root/scripts/write-web-configuration.sh" prod "$temp_dir/public.json"
grep -q -- 'kv show --name afc-appconfig-prod ' "$AZ_TEST_LOG"
jq -e 'keys == ["ApiBaseUrl"] and .ApiBaseUrl == "https://api.example.test/"' "$temp_dir/public.json" > /dev/null
if TEST_API_URL="https://user:secret@api.example.test/" PATH="$temp_dir:$PATH" \
  bash "$root/scripts/write-web-configuration.sh" prod "$temp_dir/public.json"; then
  echo "Credentials were accepted in public configuration." >&2; exit 1
fi

: > "$AZ_TEST_LOG"
PATH="$temp_dir:$PATH" bash "$root/scripts/configure-identity.sh" dev \
  "https://tenant.ciamlogin.com/tenant-id/v2.0" \
  "https://tenant.ciamlogin.com/tenant-id/v2.0" \
  spa-client-id api-audience api://api-audience/access_as_user
grep -q -- '--key Authentication:Authority --value https://tenant.ciamlogin.com/tenant-id/v2.0' "$AZ_TEST_LOG"
grep -q -- '--key Authentication:Issuer --value https://tenant.ciamlogin.com/tenant-id/v2.0' "$AZ_TEST_LOG"
grep -q -- '--key Authentication:Enabled --value false' "$AZ_TEST_LOG"
if PATH="$temp_dir:$PATH" bash "$root/scripts/configure-identity.sh" dev \
  "http://tenant.ciamlogin.com/tenant-id/v2.0" \
  "https://tenant.ciamlogin.com/tenant-id/v2.0" \
  spa-client-id api-audience api://api-audience/access_as_user 2>/dev/null; then
  echo "HTTP identity authority was accepted." >&2
  exit 1
fi
export OIDC_TEST_ISSUER="https://tenant.ciamlogin.com/tenant-id/v2.0"
PATH="$temp_dir:$PATH" bash "$root/scripts/verify-identity-discovery.sh" \
  "$OIDC_TEST_ISSUER" "$OIDC_TEST_ISSUER"
grep -q -- 'https://tenant.ciamlogin.com/tenant-id/v2.0/.well-known/openid-configuration' "$AZ_TEST_LOG"
if PATH="$temp_dir:$PATH" bash "$root/scripts/verify-identity-discovery.sh" \
  "$OIDC_TEST_ISSUER" "https://wrong-issuer.example/" 2>/dev/null; then
  echo "Mismatched OIDC issuer was accepted." >&2
  exit 1
fi
echo "Configuration seeding tests passed."
