#!/usr/bin/env bash
set -euo pipefail

authority="${1:?Usage: verify-identity-discovery.sh <authority> <expected-issuer>}"
issuer="${2:?Missing exact issuer from the tenant discovery document}"

for entry in "Authority:$authority" "Issuer:$issuer"; do
  name="${entry%%:*}"
  value="${entry#*:}"
  if [[ "$value" != https://* || "$value" == *\?* || "$value" == *\#* ]]; then
    echo "$name must be an HTTPS URL without a query or fragment." >&2
    exit 1
  fi
done

metadata_url="${authority%/}/.well-known/openid-configuration"
metadata="$(curl --fail --silent --show-error "$metadata_url")"
discovered_issuer="$(jq -r '.issuer // empty' <<< "$metadata")"
if [[ "$discovered_issuer" != "$issuer" ]]; then
  echo "OIDC discovery issuer does not match the expected issuer." >&2
  exit 1
fi
for field in authorization_endpoint token_endpoint jwks_uri; do
  endpoint="$(jq -r ".${field} // empty" <<< "$metadata")"
  if [[ "$endpoint" != https://* ]]; then
    echo "OIDC discovery must provide an HTTPS $field." >&2
    exit 1
  fi
done

echo "OIDC discovery metadata is valid for the expected issuer."
