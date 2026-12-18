#!/usr/bin/env bash
# Build and package installable artifacts for both extensions into ./release/:
#   - release/click-to-code-vscode.vsix
#   - release/click-to-code-chrome.zip
#
# Usage:
#   ./scripts/package.sh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RELEASE_DIR="$ROOT_DIR/release"

cd "$ROOT_DIR"

./scripts/build.sh --filter "./packages/*"

mkdir -p "$RELEASE_DIR"

# Package VS Code extension (.vsix). Dependencies are bundled via esbuild.
(
  cd "$ROOT_DIR/packages/vscode-extension"
  pnpm exec vsce package \
    --no-dependencies \
    --allow-missing-repository \
    --out "$RELEASE_DIR/click-to-code-vscode.vsix"
)

# Package Chrome extension (.zip) from built dist directory.
rm -f "$RELEASE_DIR/click-to-code-chrome.zip"
(
  cd "$ROOT_DIR/packages/chrome-extension/dist"
  zip -r "$RELEASE_DIR/click-to-code-chrome.zip" .
)

echo "Packaged artifacts:"
ls -lh "$RELEASE_DIR/click-to-code-vscode.vsix" "$RELEASE_DIR/click-to-code-chrome.zip"
