#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Environment required}"
shift
case "$environment" in dev|prod) ;; *) echo "Invalid environment." >&2; exit 1 ;; esac
group="rg-afc-$environment"
name="afc-api-$environment"

state="$(az account show "$@" --query state --output tsv)"
if [ "$state" != Enabled ]; then
  echo "Azure subscription state is ${state:-unknown}; an enabled subscription is required before checking API identity." >&2
  exit 1
fi

# Only a successful empty inventory permits first-time production bootstrap.
matches="$(az containerapp list --resource-group "$group" "$@" \
  --query "[?name=='$name'].name" --output json |
  jq -esr --arg name "$name" '
    if length == 1 and (.[0] == [] or .[0] == [$name]) then .[0] | length
    else error("Invalid API inventory") end')"
if [ "$matches" = 0 ]; then
  echo '[]'
  exit 0
fi

# Read the identity and revision together from the named app, not a collection projection.
az containerapp show --resource-group "$group" --name "$name" "$@" \
  --query "{name:name,identity:identity,image:properties.template.containers[0].image,endpoints:properties.template.containers[0].env[?name=='AppConfiguration__Endpoint'].value}" \
  --output json |
  jq -ecs --arg name "$name" '
    if length == 1 and .[0].name == $name and (.[0].identity | type == "object") then .
    else error("Cannot verify the existing API identity; refusing bootstrap or migration") end'
