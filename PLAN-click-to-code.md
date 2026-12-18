# Plan: click-to-code (Chrome extension -> VS Code highlight)

Click an element on a web page; VS Code opens the source file and highlights the matching code.

## Architecture

```
Page (dev build) --data-attr / framework debug info--> Chrome content script
   -> background service worker -> WebSocket (localhost) -> VS Code extension
   -> open file, reveal range, decorate
```

- Monorepo, `pnpm` workspaces, TypeScript: `packages/protocol`, `packages/chrome-extension`, `packages/vscode-extension`.
- Transport: VS Code extension runs a WebSocket server on `127.0.0.1` (fixed default port, configurable). Chrome background worker is the client (MV3 workers can use WebSocket).
- Element -> source mapping (the hard part), in order of preference:
  1. Framework debug info: React (`_debugSource` / fiber owner; React 19 lacks it, so a build plugin is needed), Vue (`__file`), Svelte (`__svelte_meta`).
  2. Build-time plugin injecting `data-source="path:line:col"` attributes (works for any JSX/HTML template).
  3. Fallback: source maps / CSS selector search in workspace (best effort).
- Message shape (shared in `protocol`): `{ type: "reveal", file, line, column, endLine?, endColumn? }` using enums for message types.

## Phases

### Phase 1: Monorepo scaffold [STATUS: TODO]
- Goal: Buildable, lint-clean pnpm workspace with three empty packages.
- Tasks:
  - [ ] `pnpm-workspace.yaml`, root `package.json`, shared `tsconfig.base.json`, `.gitignore`
  - [ ] Scaffold packages (`protocol`, `chrome-extension` via Vite, `vscode-extension` via esbuild)
  - [ ] Scripts in `scripts/`: `build.sh`, `test.sh`, `dev.sh`
  - [ ] Test runner (vitest) wired for all packages
- Done when: `scripts/build.sh` and `scripts/test.sh` pass on a clean checkout.

### Phase 2: Protocol package [STATUS: TODO]
- Goal: Typed, validated message contract shared by both sides.
- Tasks:
  - [ ] `MessageType` enum, `RevealMessage` type, parse/validate function
  - [ ] Source location parser (`path:line:col` string -> object)
  - [ ] Unit tests (valid, malformed, missing fields)
- Done when: protocol tests pass; both extensions can import the package.

### Phase 3: VS Code extension - server and reveal [STATUS: TODO]
- Goal: VS Code receives a reveal message and opens/highlights the range.
- Tasks:
  - [ ] Activate on startup; start WebSocket server using `host`/`port` settings (default `127.0.0.1:9123`)
  - [ ] Handler: resolve file (absolute or workspace-relative), open, reveal range, select
  - [ ] Temporary highlight decoration that fades after a few seconds
  - [ ] Status bar item (listening / connected); command to restart server
  - [ ] Reject files outside configured roots (see Phase 5)
  - [ ] Unit tests for path resolution/validation; manual test with a `wscat` message
- Done when: sending a reveal message via CLI opens and highlights the correct lines in the Extension Development Host.

### Phase 4: VS Code side panel (activity bar view) [STATUS: TODO]
- Goal: A "Click to Code" activity-bar container (like the Git panel) to control the server.
- Tasks:
  - [ ] `viewsContainers.activitybar` + a webview view (needs inputs, so webview over TreeView)
  - [ ] Server section: host input (`127.0.0.1` default, `0.0.0.0` allowed), port input, Start/Stop/Apply, status (listening/clients connected)
  - [ ] Persist to extension settings (`clickToCode.host`, `clickToCode.port`); restart server on apply
  - [ ] Shared-secret token field, auto-generated; REQUIRED when host is not loopback (0.0.0.0 exposes the server to the LAN)
  - [ ] Warning banner when host is non-loopback; server refuses clients without a valid token in that mode
  - [ ] Validate input (IP/port format) with unit tests
- Done when: changing host to `0.0.0.0` in the panel restarts the server on that address; connections without the token are rejected.

### Phase 5: Multiple project roots and routing [STATUS: TODO]
- Goal: Several frontends (`./frontend`, `./admin-dashboard`) each get their clicks routed to the right directory.
- Good idea? Yes, but a root list alone is ambiguous: both apps may have `src/App.tsx`. Routing rules, in order:
  1. Chrome sends the page origin (e.g. `localhost:3000`). Each root entry has an optional **origin pattern**; a match picks that root (most reliable).
  2. Absolute source path inside exactly one root -> that root.
  3. Relative path: try each root; if exactly one contains the file, use it.
  4. Still ambiguous -> VS Code quick-pick (or open the first and notify).
- Tasks:
  - [ ] Add `origin` to the protocol message (Phase 2 type update + tests)
  - [ ] Root entry model: `{ name, path (relative to workspace or absolute), originPattern? }`; stored in settings (`clickToCode.roots`)
  - [ ] Panel section: list roots, add (folder picker), remove, edit name/origin pattern, enable toggle
  - [ ] Router module implementing the rules above; refuse paths that escape all roots
  - [ ] Unit tests: two roots with same relative file, origin match, absolute path, ambiguity, traversal (`../`) rejection
- Done when: with two roots and two origins configured, a reveal message from each origin opens the file in its own root.

### Phase 6: Chrome extension - picker and transport [STATUS: TODO]
- Goal: Pick an element in the page and send its raw info to VS Code.
- Tasks:
  - [ ] MV3 manifest (content script, service worker, action, minimal permissions)
  - [ ] Toggle picker mode (toolbar button + shortcut); hover overlay; click captures element (prevent page default)
  - [ ] Content script -> service worker messaging; worker maintains WebSocket with reconnect
  - [ ] Popup/badge showing connection state; settings for server address (non-localhost) and token; include page origin in every message
- Done when: clicking an element with a hardcoded `data-source` attribute on a test page highlights the right code in VS Code.

### Phase 7: Source resolution - data attribute and React/Vue [STATUS: TODO]
- Goal: Map real dev-mode elements to source locations.
- Tasks:
  - [ ] Resolver chain interface; implement `data-source` attribute resolver (walks up ancestors)
  - [ ] React fiber resolver (dev builds), Vue `__file` resolver
  - [ ] Run resolvers in page main world (injected script) since content scripts are isolated
  - [ ] Unit tests with jsdom fixtures; example apps under `examples/` (React+Vite, Vue+Vite)
- Done when: clicking elements in both example apps jumps to the correct component file/line.

### Phase 8: Build plugin for source attributes [STATUS: TODO]
- Goal: Reliable mapping where framework debug info is missing (e.g. React 19, plain HTML).
- Tasks:
  - [ ] Vite plugin `packages/vite-plugin-source-attr` adding `data-source` to JSX/template elements in dev only
  - [ ] Tests on transform output; wire into example apps
- Done when: React 19 example resolves to exact line/column; plugin is a no-op in production builds.

### Phase 9: Polish and packaging [STATUS: TODO]
- Goal: Installable, documented, safe.
- Tasks:
  - [ ] Error UX: not connected, unresolved element, file not found
  - [ ] Settings: port, enabled hosts (default `localhost`), highlight duration
  - [ ] Package `.vsix` (`vsce`) and Chrome zip; `scripts/package.sh`
  - [ ] README with setup, supported frameworks, limitations
- Done when: fresh install of both packages works end-to-end following the README.

## Unknowns, risks, assumptions

- Assumption: target is local dev servers (dev builds), not arbitrary production sites; production sites lack source info (only source-map fallback, deferred).
- Assumption: TypeScript, pnpm, Vite, VS Code only (not Cursor/other forks, though they likely work).
- Risk: React 19 removed `_debugSource`; handled by Phase 6 plugin.
- Risk: any web page can reach a localhost WebSocket; mitigate with roots-only paths. With `0.0.0.0` the LAN can reach it too, hence the mandatory token. Traffic is plain `ws://` (no TLS), so use only on trusted networks.
- Assumption: Chrome extension host permissions must include a custom address if it is not localhost.
- Assumption: Phase 3 works with the single open workspace folder; Phase 5 replaces that with the roots list.
- Risk: MV3 service workers get suspended; needs reconnect/keepalive.
- Question (non-blocking): which frameworks matter most? Plan assumes React and Vue first.
