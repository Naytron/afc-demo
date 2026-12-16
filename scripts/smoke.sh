#!/usr/bin/env bash
set -euo pipefail

site_url="${1:?Usage: smoke.sh <site-url> <api-url>}"
api_url="${2:?Usage: smoke.sh <site-url> <api-url>}"
expected_commit="${3:-}"
expected_checksum="${4:-}"

curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 5 --retry-all-errors --retry-delay 5 "${api_url%/}/health" |
  jq -e '.status == "ok"' > /dev/null
curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 5 --retry-all-errors --retry-delay 5 "${api_url%/}/api/configuration" |
  jq -e '(.displayName | type == "string" and length > 0) and (.authentication.enabled | type == "boolean")' > /dev/null
curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 5 --retry-all-errors --retry-delay 5 "${site_url%/}/" |
  grep --quiet 'id="app"'

if [ -n "$expected_commit" ]; then
  curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 5 --retry-all-errors --retry-delay 5 \
    "${site_url%/}/deployment-config.json" |
    jq -e --arg api "${api_url%/}/" '.ApiBaseUrl == $api' > /dev/null
  curl --fail --silent --show-error --connect-timeout 10 --max-time 30 --retry 5 --retry-all-errors --retry-delay 5 \
    "${site_url%/}/release-version.json" |
    jq -e --arg commit "$expected_commit" --arg checksum "$expected_checksum" \
      '.commit == $commit and (.webSha256 | test("^[a-f0-9]{64}$")) and
        ($checksum == "" or .webSha256 == $checksum)' > /dev/null
fi
