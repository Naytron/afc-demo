#!/usr/bin/env bash
set -euo pipefail

resource_group="${1:?Usage: configure-app-configuration.sh <resource-group> <environment>}"
environment="${2:?Usage: configure-app-configuration.sh <resource-group> <environment>}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

store_name="$(bash "$(dirname "$0")/active-configuration-store.sh" "$environment")"
store_id="$(az appconfig show --name "$store_name" --resource-group "$resource_group" --query id --output tsv)"
existing_keys="$(az appconfig kv list --name "$store_name" --auth-mode login --all --output json)"

set_value() {
  az appconfig kv set --name "$store_name" --auth-mode login \
    --key "$1" --value "$2" --yes --output none
}

seed_value() {
  if ! jq -e --arg key "$1" 'any(.[]; .key == $key and .label == null)' \
    <<< "$existing_keys" > /dev/null; then
    set_value "$1" "$2"
  fi
}

seed_value "Application:DisplayName" "AFC Trophy"
seed_value "Application:Environment" "$environment"
seed_value "Application:TestValue" "app-configuration-${environment}-ready"
seed_value "Application:Sentinel" "1"
seed_value "FootballData:Provider" "Mock"
seed_value "FootballData:BaseUrl" "https://api.football-data.org/v4/"
seed_value "FootballData:ApiFootballBaseUrl" "https://v3.football.api-sports.io/"
seed_value "FootballData:Season" "0"
seed_value "Authentication:Enabled" "false"
seed_value "Authentication:Authority" ""
seed_value "Authentication:Issuer" ""
seed_value "Authentication:ClientId" ""
seed_value "Authentication:Audience" ""
seed_value "Authentication:ApiScope" ""
seed_value "Authentication:RequiredScope" "access_as_user"
seed_value "Cosmos:Database" "afc"
seed_value "Cosmos:UsersContainer" "users"

api_host="$(az containerapp show --name "afc-api-${environment}" --resource-group "$resource_group" \
  --query properties.configuration.ingress.fqdn --output tsv)"
test -n "$api_host"
set_value "ApiBaseUrl" "https://${api_host}/"
cosmos_endpoint="$(az cosmosdb list --resource-group "$resource_group" \
  --query "[?starts_with(name, 'afc-cosmos-${environment}-')].documentEndpoint | [0]" --output tsv)"
if [ -z "$cosmos_endpoint" ]; then
  echo "Provision infra/accounts.bicep before configuring Cosmos:Endpoint." >&2
  exit 1
fi
set_value "Cosmos:Endpoint" "$cosmos_endpoint"

flags=(
  'trophy-screen:true'
  'lineup-notification:true'
  'player-ratings:false'
  'transfer-news:false'
  'search:false'
  'premium-tier:false'
)

for entry in "${flags[@]}"; do
  flag="${entry%%:*}"
  enabled="${entry##*:}"
  if jq -e --arg key ".appconfig.featureflag/$flag" \
    'any(.[]; .key == $key and .label == null)' <<< "$existing_keys" > /dev/null; then
    continue
  fi
  arguments=(
    --name "$store_name"
    --feature "$flag"
    --yes
    --auth-mode login
    --output none
  )
  az appconfig feature set \
    "${arguments[@]}"
  if [ "$enabled" = true ]; then
    az appconfig feature enable "${arguments[@]}"
  else
    az appconfig feature disable "${arguments[@]}"
  fi
done

echo "Application settings and feature flags are configured in $store_id (existing settings preserved; service endpoints refreshed)."
