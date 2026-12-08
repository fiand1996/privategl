#!/usr/bin/env bash
set -euo pipefail

# Normalizes tag/version inputs, validates SemVer, checks duplicate tags on
# workflow_dispatch, builds component-scoped release notes, and computes
# Docker / Mobile metadata for GitHub Actions outputs.

TARGET="${1:?Usage: prepare-release.sh <app|ml|ml-lite|mobile>}"
EVENT_NAME="${GITHUB_EVENT_NAME:?}"
REF_NAME="${GITHUB_REF_NAME:-}"
RAW_VERSION="${INPUT_VERSION:-}"
CUSTOM_NOTES="${INPUT_NOTES:-}"
RAW_DRAFT="${INPUT_DRAFT:-false}"
SHORT_SHA="$(git rev-parse --short=7 HEAD)"
REPO_LC="$(printf '%s' "${GITHUB_REPOSITORY:-fiand1996/privategl}" | tr '[:upper:]' '[:lower:]')"

case "$TARGET" in
  app)
    TAG_PREFIX="v"
    MATCH_PATTERN="v[0-9]*"
    DEFAULT_TITLE_PREFIX="PrivateGL Server"
    PATH_FILTERS=(apps/api apps/web packages/contracts Dockerfile package.json pnpm-lock.yaml)
    ;;
  ml)
    TAG_PREFIX="ml-v"
    MATCH_PATTERN="ml-v*"
    DEFAULT_TITLE_PREFIX="PrivateGL ML Service"
    PATH_FILTERS=(apps/ml)
    ;;
  ml-lite)
    TAG_PREFIX="ml-lite-v"
    MATCH_PATTERN="ml-lite-v*"
    DEFAULT_TITLE_PREFIX="PrivateGL ML Lite Service"
    PATH_FILTERS=(apps/ml-lite)
    ;;
  mobile)
    TAG_PREFIX="mobile-v"
    MATCH_PATTERN="mobile-v*"
    DEFAULT_TITLE_PREFIX="PrivateGL Mobile"
    PATH_FILTERS=(apps/mobile)
    ;;
  *)
    echo "Unknown target: $TARGET" >&2
    exit 1
    ;;
esac

if [[ "$EVENT_NAME" == "workflow_dispatch" ]]; then
  if [[ -z "${RAW_VERSION// }" ]]; then
    echo "Input 'version' is required when triggering manually." >&2
    exit 1
  fi
  CLEAN="$RAW_VERSION"
  CLEAN="${CLEAN#"$TAG_PREFIX"}"
  CLEAN="${CLEAN#v}"
  TAG="${TAG_PREFIX}${CLEAN}"
  VERSION="$CLEAN"
  IS_DISPATCH="true"
else
  TAG="$REF_NAME"
  VERSION="${TAG#"$TAG_PREFIX"}"
  IS_DISPATCH="false"
fi

if [[ ! "$VERSION" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "Invalid SemVer '$VERSION' (derived tag '$TAG'). Expected e.g. 1.0.0 or 1.0.0-rc.1" >&2
  exit 1
fi

MAJOR="${BASH_REMATCH[1]}"
MINOR="${BASH_REMATCH[2]}"
PATCH="${BASH_REMATCH[3]}"
PRERELEASE_SUFFIX="${BASH_REMATCH[4]:-}"

if [[ -n "$PRERELEASE_SUFFIX" ]]; then
  IS_PRERELEASE="true"
else
  IS_PRERELEASE="false"
fi

if [[ "$IS_DISPATCH" == "true" ]]; then
  if git rev-parse -q --verify "refs/tags/${TAG}" >/dev/null; then
    echo "Tag '${TAG}' already exists. Refusing to overwrite an existing release." >&2
    exit 1
  fi
fi

if [[ "$TARGET" == "mobile" ]]; then
  if (( MINOR >= 100 || PATCH >= 100 )); then
    echo "Minor/patch must be < 100 for deterministic Android versionCode." >&2
    exit 1
  fi
  BUILD_NUMBER="$(( MAJOR * 10000 + MINOR * 100 + PATCH ))"
else
  BUILD_NUMBER=""
fi

if [[ "$IS_DISPATCH" == "true" ]]; then
  RANGE_END="HEAD"
  PREV_TAG="$(git describe --tags --abbrev=0 --match "$MATCH_PATTERN" 2>/dev/null || true)"
else
  RANGE_END="$TAG"
  PREV_TAG="$(git describe --tags --abbrev=0 --match "$MATCH_PATTERN" "${TAG}^" 2>/dev/null || true)"
fi

if [[ -n "$PREV_TAG" ]]; then
  LOG_RANGE="${PREV_TAG}..${RANGE_END}"
else
  LOG_RANGE="${RANGE_END}"
fi

COMMITS="$(git log "$LOG_RANGE" --no-merges --pretty=format:"%s (%h)" -- "${PATH_FILTERS[@]}" || true)"

NOTES_FILE="${RUNNER_TEMP:-/tmp}/release-notes-${TARGET}.md"
{
  if [[ -n "${CUSTOM_NOTES// }" ]]; then
    printf '%s\n\n' "$CUSTOM_NOTES"
  fi

  FEATURES=""
  FIXES=""
  OTHERS=""

  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    if [[ "$line" == *"feat"*":"* ]]; then
      FEATURES+="- ${line}"$'\n'
    elif [[ "$line" == *"fix"*":"* ]]; then
      FIXES+="- ${line}"$'\n'
    else
      OTHERS+="- ${line}"$'\n'
    fi
  done <<< "$COMMITS"

  if [[ -n "$FEATURES" ]]; then
    printf '### ✨ Features\n%s\n' "$FEATURES"
  fi
  if [[ -n "$FIXES" ]]; then
    printf '### 🐛 Bug Fixes\n%s\n' "$FIXES"
  fi
  if [[ -n "$OTHERS" ]]; then
    printf '### 🔧 Other Changes\n%s\n' "$OTHERS"
  fi
  if [[ -z "$FEATURES" && -z "$FIXES" && -z "$OTHERS" && -z "${CUSTOM_NOTES// }" ]]; then
    printf 'Maintenance release `%s`.\n\n' "$TAG"
  fi

  if [[ "$TARGET" == "app" ]]; then
    printf '### 🐳 Docker Image\n```bash\ndocker pull ghcr.io/%s:%s\n```\n\n' "$REPO_LC" "$VERSION"
  elif [[ "$TARGET" == "ml" ]]; then
    printf '### 🧠 Docker Images\n```bash\ndocker pull ghcr.io/%s-ml:%s-cuda\ndocker pull ghcr.io/%s-ml:%s-cpu\n```\n\n' "$REPO_LC" "$VERSION" "$REPO_LC" "$VERSION"
  elif [[ "$TARGET" == "ml-lite" ]]; then
    printf '### 🪶 Docker Image (CPU / ARM64 + AMD64)\n```bash\ndocker pull ghcr.io/%s-ml-lite:%s\n```\n\n' "$REPO_LC" "$VERSION"
  else
    printf '### 📱 Android APK Guide\n- **`arm64-v8a`**: Recommended for almost all modern Android devices (smallest size).\n- **`armeabi-v7a`**: Older 32-bit ARM devices.\n- **`universal`**: Fallback APK supporting all ABIs.\n\n'
  fi

  if [[ -n "$PREV_TAG" ]]; then
    printf '**Previous release:** `%s`\n' "$PREV_TAG"
  fi
} > "$NOTES_FILE"

if [[ "$TARGET" == "app" ]]; then
  DOCKER_TAGS="ghcr.io/${REPO_LC}:${VERSION}"$'\n'"ghcr.io/${REPO_LC}:sha-${SHORT_SHA}"
  if [[ "$IS_PRERELEASE" == "false" ]]; then
    DOCKER_TAGS+=$'\n'"ghcr.io/${REPO_LC}:${MAJOR}.${MINOR}"$'\n'"ghcr.io/${REPO_LC}:${MAJOR}"$'\n'"ghcr.io/${REPO_LC}:latest"
  fi
elif [[ "$TARGET" == "ml" ]]; then
  ML_CUDA_TAGS="ghcr.io/${REPO_LC}-ml:${VERSION}-cuda"$'\n'"ghcr.io/${REPO_LC}-ml:sha-${SHORT_SHA}-cuda"
  ML_CPU_TAGS="ghcr.io/${REPO_LC}-ml:${VERSION}-cpu"$'\n'"ghcr.io/${REPO_LC}-ml:sha-${SHORT_SHA}-cpu"
  if [[ "$IS_PRERELEASE" == "false" ]]; then
    ML_CUDA_TAGS+=$'\n'"ghcr.io/${REPO_LC}-ml:${MAJOR}.${MINOR}-cuda"$'\n'"ghcr.io/${REPO_LC}-ml:${MAJOR}-cuda"$'\n'"ghcr.io/${REPO_LC}-ml:cuda"$'\n'"ghcr.io/${REPO_LC}-ml:${VERSION}"$'\n'"ghcr.io/${REPO_LC}-ml:latest"
    ML_CPU_TAGS+=$'\n'"ghcr.io/${REPO_LC}-ml:${MAJOR}.${MINOR}-cpu"$'\n'"ghcr.io/${REPO_LC}-ml:${MAJOR}-cpu"$'\n'"ghcr.io/${REPO_LC}-ml:cpu"
  fi
elif [[ "$TARGET" == "ml-lite" ]]; then
  DOCKER_TAGS="ghcr.io/${REPO_LC}-ml-lite:${VERSION}"$'\n'"ghcr.io/${REPO_LC}-ml-lite:sha-${SHORT_SHA}"
  if [[ "$IS_PRERELEASE" == "false" ]]; then
    DOCKER_TAGS+=$'\n'"ghcr.io/${REPO_LC}-ml-lite:${MAJOR}.${MINOR}"$'\n'"ghcr.io/${REPO_LC}-ml-lite:${MAJOR}"$'\n'"ghcr.io/${REPO_LC}-ml-lite:latest"
  fi
fi

{
  echo "tag=${TAG}"
  echo "version=${VERSION}"
  echo "major=${MAJOR}"
  echo "minor=${MINOR}"
  echo "patch=${PATCH}"
  echo "short_sha=${SHORT_SHA}"
  echo "build_number=${BUILD_NUMBER}"
  echo "prev_tag=${PREV_TAG}"
  echo "is_dispatch=${IS_DISPATCH}"
  echo "is_draft=${RAW_DRAFT}"
  echo "is_prerelease=${IS_PRERELEASE}"
  echo "release_title=${DEFAULT_TITLE_PREFIX} v${VERSION}"
  echo "notes_file=${NOTES_FILE}"
  if [[ "$TARGET" == "app" || "$TARGET" == "ml-lite" ]]; then
    echo "docker_tags<<__EOF_TAGS__"
    printf '%s\n' "$DOCKER_TAGS"
    echo "__EOF_TAGS__"
  elif [[ "$TARGET" == "ml" ]]; then
    echo "ml_cuda_tags<<__EOF_CUDA__"
    printf '%s\n' "$ML_CUDA_TAGS"
    echo "__EOF_CUDA__"
    echo "ml_cpu_tags<<__EOF_CPU__"
    printf '%s\n' "$ML_CPU_TAGS"
    echo "__EOF_CPU__"
  fi
} >> "$GITHUB_OUTPUT"
