#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
temp_dir="$(mktemp -d)"
trap 'rm -f "$temp_dir/curl"; rmdir "$temp_dir"' EXIT
sha="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
checksum="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
export TEST_COMMIT="$sha" TEST_CHECKSUM="$checksum"

cat > "$temp_dir/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  *"/health") printf '{"status":"%s"}' "${HEALTH_STATUS:-ok}" ;;
  *"/api/configuration")
    if [ -n "${API_CONFIGURATION:-}" ]; then printf '%s' "$API_CONFIGURATION"
    else echo '{"displayName":"AFC Trophy","authentication":{"enabled":false}}'; fi ;;
  *"/deployment-config.json") printf '{"ApiBaseUrl":"%s"}' "${DEPLOYMENT_API:-https://api.test/}" ;;
  *"/release-version.json") printf '{"commit":"%s","webSha256":"%s"}' "$TEST_COMMIT" "$TEST_CHECKSUM" ;;
  *"https://site.test/") echo '<div id="app"></div>' ;;
  *) echo "Unexpected curl arguments." >&2; exit 1 ;;
esac
MOCK
chmod +x "$temp_dir/curl"
export PATH="$temp_dir:$PATH"
bash "$root/scripts/smoke.sh" https://site.test https://api.test "$sha" "$checksum"
if TEST_COMMIT=wrong bash "$root/scripts/smoke.sh" https://site.test https://api.test "$sha" "$checksum"; then
  echo "Previous frontend commit was accepted." >&2; exit 1
fi
if TEST_CHECKSUM=wrong bash "$root/scripts/smoke.sh" https://site.test https://api.test "$sha" "$checksum"; then
  echo "Mismatched frontend artifact was accepted." >&2; exit 1
fi
for status in failed degraded; do
  if HEALTH_STATUS="$status" bash "$root/scripts/smoke.sh" https://site.test https://api.test "$sha" "$checksum"; then
    echo "Unhealthy API was accepted." >&2; exit 1
  fi
done
if API_CONFIGURATION='{}' bash "$root/scripts/smoke.sh" https://site.test https://api.test "$sha" "$checksum"; then
  echo "Broken API configuration was accepted." >&2; exit 1
fi
if DEPLOYMENT_API=https://wrong.test/ bash "$root/scripts/smoke.sh" https://site.test https://api.test "$sha" "$checksum"; then
  echo "Frontend pointing at the wrong API was accepted." >&2; exit 1
fi
echo "Release marker, artifact checksum and health smoke tests passed."
