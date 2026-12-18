#!/usr/bin/env bash
# Start all workspace packages in watch mode for local development.
#
# Usage:
#   ./scripts/dev.sh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

pnpm --filter @click-to-code/protocol build
pnpm -r --parallel dev
