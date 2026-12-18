#!/usr/bin/env bash
# Bump project versions (root, workspace packages, Chrome manifest), create a
# release commit and annotated git tag (vX.Y.Z), and optionally push the commit
# and tag to origin to trigger the GitHub Release workflow.
#
# Usage:
#   ./scripts/release.sh <major|minor|patch> [--push]
#
# Examples:
#   ./scripts/release.sh patch
#   ./scripts/release.sh minor --push
#   ./scripts/release.sh major --push

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
Usage: ./scripts/release.sh <major|minor|patch> [--push]

Bumps the version in package.json, packages/*/package.json, and
packages/chrome-extension/public/manifest.json, commits the bump, and creates
an annotated git tag v<version>.

Options:
  --push    Push the release commit and tag to origin (triggers GitHub Release CI)
  -h, --help  Show this help message
EOF
}

BUMP_TYPE=""
SHOULD_PUSH=false

for arg in "$@"; do
  case "$arg" in
    major|minor|patch)
      if [[ -n "$BUMP_TYPE" ]]; then
        echo "Error: multiple bump types specified." >&2
        usage >&2
        exit 1
      fi
      BUMP_TYPE="$arg"
      ;;
    --push)
      SHOULD_PUSH=true
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Error: unknown argument '$arg'." >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ -z "$BUMP_TYPE" ]]; then
  echo "Error: bump type (major, minor, or patch) is required." >&2
  usage >&2
  exit 1
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Error: tracked working tree has uncommitted changes. Commit or stash them first." >&2
  exit 1
fi

CURRENT_BRANCH="$(git symbolic-ref --short HEAD 2>/dev/null || true)"
if [[ "$SHOULD_PUSH" == true && -z "$CURRENT_BRANCH" ]]; then
  echo "Error: cannot use --push from a detached HEAD." >&2
  exit 1
fi

NEXT_VERSION="$(node "$ROOT_DIR/scripts/bump-version.mjs" "$BUMP_TYPE" --dry-run)"
TAG_NAME="v$NEXT_VERSION"

if git rev-parse -q --verify "refs/tags/$TAG_NAME" >/dev/null; then
  echo "Error: git tag '$TAG_NAME' already exists." >&2
  exit 1
fi

node "$ROOT_DIR/scripts/bump-version.mjs" "$BUMP_TYPE" >/dev/null

mapfile -t VERSIONED_FILES < <(node "$ROOT_DIR/scripts/bump-version.mjs" --list-files)

git add "${VERSIONED_FILES[@]}"
git commit -m "chore(release): $TAG_NAME"
git tag -a "$TAG_NAME" -m "Release $TAG_NAME"

echo "Created release commit and tag: $TAG_NAME"

if [[ "$SHOULD_PUSH" == true ]]; then
  git push origin "$CURRENT_BRANCH" "$TAG_NAME"
  echo "Pushed branch '$CURRENT_BRANCH' and tag '$TAG_NAME' to origin."
else
  echo "Run the following to publish and trigger the GitHub Release workflow:"
  if [[ -n "$CURRENT_BRANCH" ]]; then
    echo "  git push origin $CURRENT_BRANCH $TAG_NAME"
  else
    echo "  git push origin $TAG_NAME"
  fi
fi
