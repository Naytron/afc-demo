#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Environment required}"
case "$environment" in dev|prod) ;; *) echo "Invalid environment." >&2; exit 1 ;; esac
shift
endpoint="$(az containerapp show --name "afc-api-$environment" --resource-group "rg-afc-$environment" \
  "$@" --query "properties.template.containers[0].env[?name=='AppConfiguration__Endpoint'].value" --output tsv)"
for name in "afc-appconfig-$environment" "afc-appconfig-$environment-v2"; do
  if [[ "${endpoint%/}" == "https://$name.azconfig.io" ]]; then
    echo "$name"
    exit 0
  fi
done
echo "Cannot determine the active AFC configuration store; refusing configuration access." >&2
exit 1
