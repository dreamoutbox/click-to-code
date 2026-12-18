#!/usr/bin/env bash
# Package and install the Click to Code VS Code extension (.vsix) into
# VS Code or a VS Code-compatible IDE (Antigravity, Cursor, VSCodium).
#
# Usage:
#   ./scripts/install-vscode.sh
#   ./scripts/install-vscode.sh --skip-package
#   VSCODE_BIN=code ./scripts/install-vscode.sh
#   VSCODE_BIN=antigravity ./scripts/install-vscode.sh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VSIX_PATH="$ROOT_DIR/release/click-to-code-vscode.vsix"
SKIP_PACKAGE=false

for arg in "$@"; do
  case "$arg" in
    --skip-package)
      SKIP_PACKAGE=true
      ;;
    -h|--help)
      echo "Usage: ./scripts/install-vscode.sh [--skip-package]"
      echo "Env:   VSCODE_BIN=<cli> (e.g. antigravity, code, code-insiders, cursor, codium)"
      exit 0
      ;;
    *)
      echo "Error: unknown argument '$arg'" >&2
      exit 1
      ;;
  esac
done

cd "$ROOT_DIR"

if [[ "$SKIP_PACKAGE" == false ]]; then
  ./scripts/package.sh
fi

if [[ ! -f "$VSIX_PATH" ]]; then
  echo "Error: VSIX not found at $VSIX_PATH. Run ./scripts/package.sh first." >&2
  exit 1
fi

find_editor_cli() {
  if [[ -n "${VSCODE_BIN:-}" ]]; then
    if command -v "$VSCODE_BIN" >/dev/null 2>&1; then
      command -v "$VSCODE_BIN"
      return 0
    fi
    if [[ -x "$VSCODE_BIN" ]]; then
      echo "$VSCODE_BIN"
      return 0
    fi
    echo "Error: VSCODE_BIN='$VSCODE_BIN' not found or not executable" >&2
    return 1
  fi

  local path_candidates=("antigravity" "code" "code-insiders" "cursor" "codium")
  for candidate in "${path_candidates[@]}"; do
    if command -v "$candidate" >/dev/null 2>&1; then
      command -v "$candidate"
      return 0
    fi
  done

  # Fallback to newest headless server CLI when running outside an IDE terminal (e.g. WSL/SSH).
  local server_cli=""
  server_cli="$(
    ls -td \
      "$HOME"/.antigravity-server/bin/*/bin/antigravity-server \
      "$HOME"/.vscode-server/bin/*/bin/code-server \
      2>/dev/null | head -n 1 || true
  )"
  if [[ -n "$server_cli" && -x "$server_cli" ]]; then
    echo "$server_cli"
    return 0
  fi

  echo "Error: no VS Code / IDE CLI found. Set VSCODE_BIN (e.g. VSCODE_BIN=code)." >&2
  return 1
}

# Given .../bin/remote-cli/<name>, locate the matching sibling headless server CLI
# (e.g. .../bin/code-server or .../bin/antigravity-server) that works even when
# VSCODE_IPC_HOOK_CLI is missing or points to a stale socket.
find_sibling_server_cli() {
  local cli_path="$1"
  if [[ "$cli_path" != */bin/remote-cli/* ]]; then
    return 1
  fi

  local bin_dir
  bin_dir="$(dirname "$(dirname "$cli_path")")"
  local cli_name
  cli_name="$(basename "$cli_path")"

  local candidates=(
    "$bin_dir/${cli_name}-server"
    "$bin_dir/antigravity-server"
    "$bin_dir/code-server"
    "$bin_dir/cursor-server"
  )
  for server_bin in "${candidates[@]}"; do
    if [[ -x "$server_bin" ]]; then
      echo "$server_bin"
      return 0
    fi
  done
  return 1
}

EDITOR_CLI="$(find_editor_cli)"
SIBLING_SERVER_CLI=""
if SIBLING_SERVER_CLI="$(find_sibling_server_cli "$EDITOR_CLI")"; then
  # If the remote-cli IPC socket is absent or dead, go straight to the sibling server CLI.
  if [[ -z "${VSCODE_IPC_HOOK_CLI:-}" || ! -S "${VSCODE_IPC_HOOK_CLI:-}" ]]; then
    EDITOR_CLI="$SIBLING_SERVER_CLI"
    SIBLING_SERVER_CLI=""
  fi
fi

INSTALL_PATH="$VSIX_PATH"
if [[ "$EDITOR_CLI" == *.exe || "$EDITOR_CLI" == *.cmd ]] && command -v wslpath >/dev/null 2>&1; then
  INSTALL_PATH="$(wslpath -w "$VSIX_PATH")"
fi

echo "Installing VSIX with:"
echo "  CLI:  $EDITOR_CLI"
echo "  VSIX: $INSTALL_PATH"

if ! "$EDITOR_CLI" --install-extension "$INSTALL_PATH" --force; then
  if [[ -n "$SIBLING_SERVER_CLI" ]]; then
    echo "Remote CLI IPC failed; retrying with headless server CLI: $SIBLING_SERVER_CLI"
    "$SIBLING_SERVER_CLI" --install-extension "$INSTALL_PATH" --force
  else
    exit 1
  fi
fi

echo "Done. Run 'Developer: Reload Window' in your editor if the extension was already active."
