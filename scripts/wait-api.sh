#!/usr/bin/env bash
set -euo pipefail

environment="${1:?Usage: wait-api.sh <dev|prod> <image>}"
image="${2:?Expected image required}"
case "$environment" in
  dev|prod) ;;
  *) echo "Environment must be dev or prod." >&2; exit 1 ;;
esac

for attempt in {1..60}; do
  state="$(az containerapp show --name "afc-api-${environment}" --resource-group "rg-afc-${environment}" \
    --query '{latest:properties.latestRevisionName,ready:properties.latestReadyRevisionName,image:properties.template.containers[0].image,mode:properties.configuration.activeRevisionsMode,state:properties.provisioningState}' --output json)"
  if jq -e --arg image "$image" '.image == $image and .mode == "Single" and
      .state == "Succeeded" and (.latest | type == "string" and length > 0) and .latest == .ready' \
      <<< "$state" > /dev/null; then
    echo "Expected API image is running in the latest ready single revision."
    exit 0
  fi
  sleep 5
done
echo "The expected API revision did not become ready after 60 readiness checks." >&2
exit 1
