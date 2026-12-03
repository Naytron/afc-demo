#!/usr/bin/env bash
set -euo pipefail

dev_run="${1:?Usage: get-next-accepted.sh <dev-run> <registry> <output>}"
registry="${2:?Trusted registry required}"
output="${3:?Output directory required}"
[[ "$dev_run" =~ ^[1-9][0-9]*$ ]]
mkdir -p "$output/accepted" "$output/candidate"
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$dev_run" > "$output/dev-run.json"
workflow_sha="$(jq -r .head_sha "$output/dev-run.json")"
node scripts/delivery.mjs verify-next-dev-run "$output/dev-run.json" "$workflow_sha" "$dev_run"
git merge-base --is-ancestor "$workflow_sha" origin/main
gh run download "$dev_run" --repo "$GITHUB_REPOSITORY" --name next-accepted-dev --dir "$output/accepted"
source_sha="$(jq -r .commit "$output/accepted/release.json")"
source_run="$(jq -r .runId "$output/accepted/release.json")"
[[ "$source_sha" =~ ^[a-f0-9]{40}$ && "$source_run" =~ ^[1-9][0-9]*$ ]]
git merge-base --is-ancestor "$source_sha" origin/main
gh api "repos/$GITHUB_REPOSITORY/actions/runs/$source_run" > "$output/source-run.json"
node scripts/delivery.mjs verify-next-run "$output/source-run.json" "$source_sha" "$source_run"
gh run download "$source_run" --repo "$GITHUB_REPOSITORY" --name next-candidate --dir "$output/candidate"
version="$(git show "${source_sha}:src/afc-web-next/package.json" | jq -er '.version | select(type == "string" and length > 0)')"
node scripts/delivery.mjs verify-next-accepted "$output/accepted/release.json" "$output/candidate/release.json" \
  "$source_sha" "$registry" "$version"
node scripts/record-next-deployment.mjs require-tag "$source_sha" "$version"
printf '%s\n' "$source_sha" > "$output/source-sha"
