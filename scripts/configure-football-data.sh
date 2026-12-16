#!/usr/bin/env bash
set -euo pipefail
set +x

environment="${1:?Usage: configure-football-data.sh <dev|prod> <season-start-year> <versioned-key-vault-secret-uri>}"
season="${2:?Season starting year required}"
secret_uri="${3:?Versioned Key Vault secret URI required}"
: "${AZURE_SUBSCRIPTION_ID:?Set the AFC Azure subscription ID explicitly}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac
if [[ ! "$season" =~ ^20[0-9]{2}$|^2100$ ]] ||
   [[ ! "$secret_uri" =~ ^https://[a-zA-Z0-9-]+\.vault\.azure\.net/secrets/[a-zA-Z0-9-]+/[a-fA-F0-9]{32}$ ]]; then
  echo "Use a season starting year (2000-2100) and a versioned Azure Key Vault secret URI." >&2
  exit 1
fi

vault_host="${secret_uri#https://}"
vault_host="${vault_host%%/*}"
vault="$(az keyvault list --resource-group "rg-afc-$environment" --subscription "$AZURE_SUBSCRIPTION_ID" \
  --query "[?properties.vaultUri=='https://${vault_host}/'].name | [0]" --output tsv)"
if [ -z "$vault" ]; then
  echo "The secret must belong to a Key Vault in the selected AFC environment." >&2
  exit 1
fi

temp_dir="$(mktemp -d)"
trap 'unset key; rm -f "$temp_dir/fixtures.json" "$temp_dir/standings.json"; rmdir "$temp_dir"' EXIT
key="$(az keyvault secret show --id "$secret_uri" --subscription "$AZURE_SUBSCRIPTION_ID" --query value --output tsv)"
if [[ ! "$key" =~ ^[a-zA-Z0-9_-]+$ ]]; then
  echo "The Key Vault secret is empty or is not a valid API-Football key." >&2
  exit 1
fi

check_provider() {
  local resource="$1" suffix="$2"
  printf 'header = "x-apisports-key: %s"\n' "$key" |
    curl --config - --fail --silent --show-error --connect-timeout 10 --max-time 20 \
      "https://v3.football.api-sports.io/${resource}?league=39&season=${season}${suffix}" \
      --output "$temp_dir/$resource.json"
  if ! jq -e '
    ((.errors | type == "array" or type == "object") and (.errors | length == 0)) and
    .paging.current == 1 and .paging.total == 1 and
    (.response | type == "array") and .results == (.response | length) and .results > 0
  ' "$temp_dir/$resource.json" > /dev/null; then
    echo "API-Football preflight failed. Check key, quota and season coverage; no configuration changed." >&2
    exit 1
  fi
}

check_provider fixtures '&team=42'
check_provider standings ''
unset key
if ! jq -e --argjson season "$season" '
  all(.response[]; .league.id == 39 and .league.season == $season and
    (.teams.home.id == 42 or .teams.away.id == 42))
' "$temp_dir/fixtures.json" > /dev/null ||
   ! jq -e --argjson season "$season" '
  (.response | length == 1) and .response[0].league.id == 39 and
  .response[0].league.season == $season and
  (.response[0].league.standings | length == 1) and
  (.response[0].league.standings[0] | length == 20) and
  any(.response[0].league.standings[0][]; .team.id == 42)
' "$temp_dir/standings.json" > /dev/null; then
  echo "Premier League coverage is incomplete or does not match the requested Arsenal season; no configuration changed." >&2
  exit 1
fi

store="$(bash "$(dirname "$0")/active-configuration-store.sh" "$environment" --subscription "$AZURE_SUBSCRIPTION_ID")"
set_value() {
  az appconfig kv set --name "$store" --subscription "$AZURE_SUBSCRIPTION_ID" --auth-mode login \
    --key "$1" --value "$2" --yes --output none
}

# Keep partial configuration changes off the live-provider path until every write succeeds.
set_value FootballData:Provider Mock
az appconfig kv set-keyvault --name "$store" --subscription "$AZURE_SUBSCRIPTION_ID" --auth-mode login \
  --key FootballData:ApiKey --secret-identifier "$secret_uri" --yes --output none
set_value FootballData:ApiFootballBaseUrl 'https://v3.football.api-sports.io/'
set_value FootballData:Season "$season"
set_value Application:Sentinel "$(date -u +%Y%m%d%H%M%S)"
set_value FootballData:Provider ApiFootball
echo "API-Football fixtures and full league-table coverage verified. Secret reference and settings saved."
echo "Restart the API through an approved deployment, then verify /api/home, /api/competitions/PL and a returned /api/fixtures/<id>."
echo "Authentication was not changed. Lineup ingestion and notifications remain unimplemented."
