#!/usr/bin/env bash
set -euo pipefail

# Pushes the Git tag on workflow_dispatch (using GITHUB_TOKEN so it doesn't
# double-trigger tag workflows), then creates or updates the GitHub Release
# with optional binary assets.

: "${TAG:?}"
: "${RELEASE_TITLE:?}"
: "${NOTES_FILE:?}"
: "${IS_DISPATCH:=false}"
: "${IS_DRAFT:=false}"
: "${IS_PRERELEASE:=false}"
: "${MAKE_LATEST:=false}"

if [[ "$IS_DISPATCH" == "true" ]]; then
  git config user.name "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git tag -a "$TAG" -m "Release ${TAG}" "${GITHUB_SHA}"
  git push origin "refs/tags/${TAG}"
fi

if gh release view "$TAG" >/dev/null 2>&1; then
  if (( $# > 0 )); then
    gh release upload "$TAG" "$@" --clobber
  fi
  EXISTING_BODY="$(gh release view "$TAG" --json body --jq '.body' || true)"
  if [[ -z "${EXISTING_BODY// }" ]]; then
    gh release edit "$TAG" --notes-file "$NOTES_FILE"
  fi
  exit 0
fi

CREATE_ARGS=(
  release create "$TAG"
  --title "$RELEASE_TITLE"
  --notes-file "$NOTES_FILE"
)

if [[ "$IS_DRAFT" == "true" ]]; then
  CREATE_ARGS+=(--draft)
elif [[ "$IS_PRERELEASE" == "true" ]]; then
  CREATE_ARGS+=(--prerelease --latest=false)
else
  CREATE_ARGS+=("--latest=${MAKE_LATEST}")
fi

if (( $# > 0 )); then
  CREATE_ARGS+=("$@")
fi

gh "${CREATE_ARGS[@]}"
