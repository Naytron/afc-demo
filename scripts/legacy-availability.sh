#!/usr/bin/env bash
set -euo pipefail

# Incremental deployments do not remove omitted tests. Adopt only the known pair to disable it.
environment="${1:?Environment required}"
component="${2:?Monitor component required}"
shift 2
resources="$(az resource list --resource-group "rg-afc-$environment" "$@" \
  --query "[].{name:name,type:type}" --output json)"
jq -er --arg prefix "afc-$component" --arg env "$environment" '
  if type != "array" then error("Invalid monitor inventory") else
    map(.type |= ascii_downcase | .name |= ascii_downcase |
      select((.type == "microsoft.insights/webtests" and .name == "\($prefix)-availability-\($env)") or
      (.type == "microsoft.insights/metricalerts" and .name == "\($prefix)-unavailable-\($env)"))) |
    if length == 0 then "false"
    elif length == 2 and (unique_by(.type) | length) == 2 then "true"
    else error("Incomplete legacy availability pair; reconcile before deployment") end
  end' <<< "$resources"
