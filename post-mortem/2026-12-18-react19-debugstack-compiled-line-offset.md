# Postmortem: React 19 `_debugStack` Reported Compiled JS Line Numbers

**Date:** 2026-12-18
**Severity:** Low
**Status:** Resolved

## Summary
When testing zero-plugin React 19 element picking in `examples/react-vite-no-plugin`, clicking `CounterCard` jumped VS Code to lines 22-23 (end of file) instead of line 7 (`<section>`). The cause was using raw compiled JS line numbers from `fiber._debugStack` without decoding Vite's inline Source Map v3.

## Impact
Affected zero-plugin React 19 + Vite apps using `ReactFiberResolver` (`_debugStack` fallback) during local development. Apps configured with `vite-plugin-source-attr` were unaffected. No production impact.

## Timeline
- `09:30` — Added `ReactFiberResolver` support for React 19 `fiber._debugStack` stack frames.
- `09:33` — Created `examples/react-vite-no-plugin` to verify zero-plugin React 19 resolution.
- `09:37` — Manual test reported clicking `<section>` jumped to `CounterCard.tsx:22-23` instead of line 7.
- `09:39` — Implemented inline Source Map v3 VLQ decoding and single-line tag range expansion; verified and committed (`4933095`).

## Root Cause
`@vitejs/plugin-react` prepends ~16 lines of React Fast Refresh preamble (`createHotContext`, `RefreshRuntime`, `$RefreshReg$`) to every `.tsx`/`.jsx` module in dev mode. V8's raw `Error.stack` inside React 19's `fiber._debugStack` records generated (compiled JS) line and column numbers without applying source maps, shifting line 7 in `CounterCard.tsx` to line 23 in the served module.

## Detection
Manual end-to-end testing on `examples/react-vite-no-plugin` (`CounterCard.tsx`). Unit tests for `ReactFiberResolver` only verified stack-frame string parsing against synthetic line numbers and did not exercise a Vite-transformed module with a Fast Refresh preamble.

## Resolution
- Added `packages/chrome-extension/src/source-map-resolver.ts` (with unit tests in `source-map-resolver.test.ts`) to fetch, cache, and VLQ-decode Vite's inline `//# sourceMappingURL=data:application/json;base64,...` and map `(generatedLine, generatedColumn)` back to original `.tsx` coordinates.
- Carried `compiledUrl` from `ReactFiberResolver` through `page-bridge.ts` into `content.ts` (warmed on hover, awaited on click).
- Added `expandSingleLineTagBounds` in `packages/vscode-extension/src/highlight-bounds.ts` so single-line reveals without `endLine` expand opening JSX/HTML tags to their matching closing tag (`L7-L20`).

## Lessons Learned / Action Items
- [x] Decode inline Source Map v3 mappings whenever resolving browser `Error.stack` coordinates (`4933095`).
- [x] Add unit tests covering VLQ source-map decoding and opening-to-closing tag range expansion (`4933095`).
- [ ] Add support for external `.js.map` `sourceMappingURL` files (in addition to inline base64 data URIs) for non-Vite dev servers such as webpack or esbuild.
- [ ] Add an integration test that transforms a real `.tsx` fixture through `@vitejs/plugin-react` and asserts the decoded `_debugStack` line matches the original source line.
