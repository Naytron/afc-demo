#!/usr/bin/env bash
set -euo pipefail

run="${1:?Usage: get-next-candidate.sh <source-run> <source-sha> <registry> <output>}"
sha="${2:?Source commit required}"
registry="${3:?Trusted registry required}"
output="${4:?Output directory required}"
[[ "$run" =~ ^[1-9][0-9]*$ && "$sha" =~ ^[a-f0-9]{40}$ ]]
test "$(git rev-parse HEAD)" = "$sha"
git merge-base --is-ancestor "$sha" origin/main
mkdir -p "$output"
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run" > "$output/source-run.json"
node scripts/delivery.mjs verify-next-run "$output/source-run.json" "$sha" "$run"
gh run download "$run" --repo "$GITHUB_REPOSITORY" --name next-candidate --dir "$output"
node scripts/delivery.mjs verify-next "$output" "$sha" "$registry" "$run"
