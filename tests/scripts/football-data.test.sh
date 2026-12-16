#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/az" "$temp_dir/curl" "$temp_dir/calls"; rmdir "$temp_dir"' EXIT
export TEST_CALLS="$temp_dir/calls"
export AZURE_SUBSCRIPTION_ID="test-subscription"
secret='https://afc-kv-dev.vault.azure.net/secrets/football-key/0123456789abcdef0123456789abcdef'

cat > "$temp_dir/az" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "$TEST_CALLS"
case "$*" in
  "containerapp show "*"AppConfiguration__Endpoint"*) echo "https://afc-appconfig-dev-v2.azconfig.io" ;;
  "keyvault list "*) echo "${TEST_VAULT-afc-kv-dev}" ;;
  "keyvault secret show "*) echo 'private-test-key' ;;
  "appconfig kv set-keyvault "*) ;;
  "appconfig kv set "*)
    if [ -n "${FAIL_SETTING:-}" ] && [[ "$*" == *"--key $FAIL_SETTING "* ]]; then exit 1; fi ;;
  *) echo "Unexpected command" >&2; exit 1 ;;
esac
MOCK
cat > "$temp_dir/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
config="$(cat)"
test "$config" = 'header = "x-apisports-key: private-test-key"'
echo "curl $*" >> "$TEST_CALLS"
output=''
for argument in "$@"; do output="$argument"; done
if [ "${PROVIDER_ERROR:-false}" = true ]; then
  echo '{"errors":{"token":"private-provider-details"},"results":0,"paging":{"current":1,"total":1},"response":[]}' > "$output"
elif [[ "$*" == *'/fixtures?'* ]]; then
  echo '{"errors":[],"results":1,"paging":{"current":1,"total":1},"response":[{"league":{"id":39,"season":2026},"teams":{"home":{"id":42},"away":{"id":50}}}]}' > "$output"
else
  jq -n --argjson season "${TABLE_SEASON:-2026}" --argjson count "${TABLE_COUNT:-20}" \
    '{errors:[],results:1,paging:{current:1,total:1},response:[{league:{id:39,season:$season,standings:[[range(0;$count) | {team:{id:(42 + .)}}]]}}]}' > "$output"
fi
MOCK
chmod +x "$temp_dir/az" "$temp_dir/curl"
export PATH="$temp_dir:$PATH"

bash "$root/scripts/configure-football-data.sh" dev 2026 "$secret"
grep -q -- 'kv set --name afc-appconfig-dev-v2 ' "$TEST_CALLS"
grep -q -- 'set-keyvault .*--key FootballData:ApiKey --secret-identifier https://' "$TEST_CALLS"
grep -q -- '--key FootballData:Provider --value ApiFootball' "$TEST_CALLS"
tail -n 1 "$TEST_CALLS" | grep -q -- '--key FootballData:Provider --value ApiFootball'
if grep -Eq 'private-test-key|Authentication:|--value private-' "$TEST_CALLS"; then
  echo "Secret exposure or authentication changes detected." >&2; exit 1
fi

for scenario in provider-error wrong-season partial-table wrong-vault; do
  : > "$TEST_CALLS"
  if (
    case "$scenario" in
      provider-error) export PROVIDER_ERROR=true ;;
      wrong-season) export TABLE_SEASON=2025 ;;
      partial-table) export TABLE_COUNT=19 ;;
      wrong-vault) export TEST_VAULT='' ;;
    esac
    bash "$root/scripts/configure-football-data.sh" dev 2026 "$secret"
  ); then echo "Unsafe provider activation: $scenario" >&2; exit 1; fi
  if grep -q 'appconfig kv' "$TEST_CALLS"; then
    echo "Configuration changed despite failed preflight." >&2; exit 1
  fi
done

for setting in FootballData:Season Application:Sentinel; do
  : > "$TEST_CALLS"
  if FAIL_SETTING="$setting" bash "$root/scripts/configure-football-data.sh" dev 2026 "$secret"; then
    echo "Failed configuration write was ignored." >&2; exit 1
  fi
  if grep -q -- '--key FootballData:Provider --value ApiFootball' "$TEST_CALLS"; then
    echo "Provider activated after failed configuration write." >&2; exit 1
  fi
done
if bash "$root/scripts/configure-football-data.sh" dev 26 "$secret"; then exit 1; fi
echo "Secure API-Football preflight and activation tests passed."
