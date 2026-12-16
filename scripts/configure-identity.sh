#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: configure-identity.sh <dev|prod> <authority> <issuer> <spa-client-id> <api-audience> <api-scope>}"
authority="${2:?Missing Entra External ID authority}"
issuer="${3:?Missing exact OIDC issuer from discovery metadata}"
client_id="${4:?Missing SPA application client ID}"
audience="${5:?Missing API audience (the token aud claim)}"
api_scope="${6:?Missing delegated API scope}"

case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

validate_https_url() {
  local name="$1"
  local value="$2"
  if [[ "$value" != https://* || "$value" == *\?* || "$value" == *\#* ]]; then
    echo "$name must be an HTTPS URL without a query or fragment." >&2
    exit 1
  fi
}

validate_https_url "Authority" "$authority"
validate_https_url "Issuer" "$issuer"

store_name="$(bash "$(dirname "$0")/active-configuration-store.sh" "$environment")"
for entry in \
  "Authentication:Authority:$authority" \
  "Authentication:Issuer:$issuer" \
  "Authentication:ClientId:$client_id" \
  "Authentication:Audience:$audience" \
  "Authentication:ApiScope:$api_scope" \
  "Authentication:RequiredScope:access_as_user" \
  "Authentication:Enabled:false"; do
  key="${entry%%:*}"
  rest="${entry#*:}"
  key="${key}:${rest%%:*}"
  value="${rest#*:}"
  az appconfig kv set --name "$store_name" --auth-mode login \
    --key "$key" --value "$value" --yes --output none
done

echo "Public OIDC settings saved for $environment. Sign-in remains disabled; validate discovery, redirect URIs, and token claims before enabling it."
