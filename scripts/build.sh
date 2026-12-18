#!/usr/bin/env bash
# Build all workspace packages in dependency order.
#
# Usage:
#   ./scripts/build.sh
#   ./scripts/build.sh --filter @click-to-code/protocol

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ $# -gt 0 ]]; then
  pnpm "$@" build
else
  pnpm -r build
fi
