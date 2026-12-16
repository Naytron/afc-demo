#!/usr/bin/env bash
set -euo pipefail

subscription="${1:?Subscription ID required}"
shift
: "${ALERT_ACTION_GROUP_ID:?An enabled ALERT_ACTION_GROUP_ID is required for cost and availability alerts}"
shopt -s nocasematch
if [[ ! "$ALERT_ACTION_GROUP_ID" =~ ^/subscriptions/([^/]+)/resourceGroups/([^/]+)/providers/Microsoft[.]Insights/actionGroups/([^/]+)$ ]] ||
   [[ "${BASH_REMATCH[1]}" != "$subscription" ]]; then
  echo "Expected an action group resource ID in the deployment subscription." >&2; exit 1
fi
enabled="$(az monitor action-group show --resource-group "${BASH_REMATCH[2]}" --name "${BASH_REMATCH[3]}" \
  "$@" --query enabled --output json)"
if [ "$enabled" != true ]; then
  echo "The notification action group must exist and be enabled." >&2; exit 1
fi
