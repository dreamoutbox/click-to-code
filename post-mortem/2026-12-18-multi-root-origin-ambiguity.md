# Postmortem: False Multi-Root Ambiguity When One Project Root Is Unpinned

**Date:** 2026-12-18
**Severity:** Low
**Status:** Resolved

## Summary
Clicking `CounterCard` in a workspace with two configured roots (`react-vite` without an `originPattern`, and `mui-vite` pinned to `localhost:3002`) triggered a VS Code disambiguation QuickPick and failed with `Ambiguous file across 2 roots; selection cancelled` when focus returned to Chrome. Root routing had fallen back to searching all roots—including roots pinned to a different port—and did not treat loopback host aliases (`localhost`, `127.0.0.1`, `[::1]`) as equivalent.

## Impact
Affected multi-root setups where two projects contained files at identical relative paths (`src/CounterCard.tsx`) and at least one root omitted `originPattern` or was accessed via `127.0.0.1` instead of `localhost`. No production impact.

## Timeline
- `09:15` — User clicked `CounterCard` on web; VS Code prompted a QuickPick between `examples/react-vite` and `examples/mui-vite`, and Chrome reported `Ambiguous file across 2 roots; selection cancelled`.
- `09:16` — Inspected `.vscode/settings.json` and `packages/vscode-extension/src/root-router.ts`; implemented unpinned-root precedence, loopback alias matching, and QuickPick auto-binding.
- `09:19` — Verified with unit tests and committed (`5347d83`).

## Root Cause
1. In `packages/vscode-extension/src/root-router.ts`, when an incoming `origin` matched zero configured `originPattern` entries, `routeRevealRequest` immediately fell back to `activeRoots` (all enabled roots). This allowed `mui-vite` (explicitly bound to `localhost:3002`) to compete with unpinned `react-vite` for clicks originating from `localhost:3000`.
2. `matchesOriginPattern` compared literal hostnames without normalizing loopback equivalents (`localhost`, `127.0.0.1`, `[::1]`), causing `http://127.0.0.1:3002` to miss a `localhost:3002` pattern.
3. Answering a VS Code QuickPick from an unfocused window is fragile because clicking back in Chrome blurs and auto-cancels the QuickPick.

## Detection
Manual end-to-end testing across `examples/react-vite` and `examples/mui-vite` after configuring two roots in `.vscode/settings.json`.

## Resolution
- Updated `routeRevealRequest` in `packages/vscode-extension/src/root-router.ts` to search unpinned roots (no `originPattern`) before roots pinned to a different port whenever an incoming `origin` has no direct match.
- Updated `matchesOriginPattern` to treat `localhost`, `127.0.0.1`, and `[::1]` as equivalent loopback hosts and to accept comma-separated patterns (e.g. `localhost:3000, localhost:5173`).
- Updated the ambiguity QuickPick in `packages/vscode-extension/src/extension.ts` to show the incoming `host:port` and automatically save it as `originPattern` on the selected root when that root was previously unpinned.
- Added unit tests in `packages/vscode-extension/src/root-router.test.ts` covering loopback aliases and unpinned-root precedence (`5347d83`).

## Lessons Learned / Action Items
- [x] Exclude roots pinned to a different `originPattern` when an unpinned root resolves the file (`5347d83`).
- [x] Normalize loopback hostnames (`localhost`, `127.0.0.1`, `[::1]`) during origin matching (`5347d83`).
- [x] Auto-persist the webpage's `host:port` onto an unpinned root after a single QuickPick disambiguation (`5347d83`).
- [ ] Pre-fill a suggested `originPattern` (e.g. detected from `package.json` `dev` script `--port`) when adding a folder via the VS Code panel's `+ Add Folder` flow.
