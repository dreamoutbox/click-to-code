#!/usr/bin/env bash
# Run typecheck, lint, and unit tests across all workspace packages.
#
# Usage:
#   ./scripts/test.sh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

pnpm typecheck
pnpm lint
pnpm -r test
