#!/usr/bin/env bash
# Build the Chrome extension, create a local Chrome user profile directory
# at <project-root>/.chrome-profile if it does not exist, load the built
# unpacked extension into Chrome, and launch the browser.
#
# Usage:
#   ./scripts/launch-chrome.sh
#   ./scripts/launch-chrome.sh http://localhost:3000
#   CHROME_BIN=chromium ./scripts/launch-chrome.sh http://localhost:3000 http://localhost:3001

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE_DIR="$ROOT_DIR/.chrome-profile"
EXTENSION_DIR="$ROOT_DIR/packages/chrome-extension/dist"

cd "$ROOT_DIR"

# Always rebuild the Chrome extension and its workspace dependencies first.
./scripts/build.sh --filter @click-to-code/chrome-extension...

if [[ ! -f "$EXTENSION_DIR/manifest.json" ]]; then
  echo "Error: built extension not found at $EXTENSION_DIR" >&2
  exit 1
fi

mkdir -p "$PROFILE_DIR"

find_chrome_binary() {
  if [[ -n "${CHROME_BIN:-}" ]]; then
    if command -v "$CHROME_BIN" >/dev/null 2>&1 || [[ -x "$CHROME_BIN" ]]; then
      echo "$CHROME_BIN"
      return 0
    fi
    echo "Error: CHROME_BIN='$CHROME_BIN' is not executable or not found on PATH" >&2
    return 1
  fi

  local candidates=(
    "google-chrome"
    "google-chrome-stable"
    "chromium"
    "chromium-browser"
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"
    "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe"
  )

  for candidate in "${candidates[@]}"; do
    if command -v "$candidate" >/dev/null 2>&1; then
      command -v "$candidate"
      return 0
    fi
    if [[ -x "$candidate" ]]; then
      echo "$candidate"
      return 0
    fi
  done

  echo "Error: Chrome/Chromium binary not found. Set CHROME_BIN to the executable path." >&2
  return 1
}

CHROME_EXECUTABLE="$(find_chrome_binary)"
LAUNCH_PROFILE_DIR="$PROFILE_DIR"
LAUNCH_EXTENSION_DIR="$EXTENSION_DIR"

# Convert paths to Windows format when launching Windows Chrome from WSL.
if [[ "$CHROME_EXECUTABLE" == *.exe ]] && command -v wslpath >/dev/null 2>&1; then
  LAUNCH_PROFILE_DIR="$(wslpath -w "$PROFILE_DIR")"
  LAUNCH_EXTENSION_DIR="$(wslpath -w "$EXTENSION_DIR")"
fi

echo "Launching Chrome with:"
echo "  Binary:    $CHROME_EXECUTABLE"
echo "  Profile:   $LAUNCH_PROFILE_DIR"
echo "  Extension: $LAUNCH_EXTENSION_DIR"

exec "$CHROME_EXECUTABLE" \
  --user-data-dir="$LAUNCH_PROFILE_DIR" \
  --load-extension="$LAUNCH_EXTENSION_DIR" \
  --no-first-run \
  --no-default-browser-check \
  "$@"
