# Click to Code

Click any UI element in your browser during local development to open and highlight its matching source code in VS Code.

![web-select-element](readme-images/web-select-element.png)

![web-comment](readme-images/web-comment.png)

## Architecture

```text
Browser dev page (data-source / React fiber / Vue __file)
  -> Chrome MAIN-world bridge (page-bridge.js)
  -> Chrome isolated content script (content.js + picker overlay)
  -> Chrome MV3 service worker (background.js WebSocket client)
  -> VS Code WebSocket server (127.0.0.1:9123 or configured address)
  -> Multi-root router -> open file, reveal range, highlight decoration
```

### Workspace Packages

- `packages/protocol` (`@click-to-code/protocol`): shared message enums, validators, and `path:line:col` parser.
- `packages/vscode-extension`: VS Code extension with WebSocket server, Activity Bar control panel, multi-root router, and temporary code highlighter.
- `packages/chrome-extension`: Chrome Manifest V3 extension with hover picker overlay, MAIN-world source resolvers, popup settings, and reconnecting WebSocket client.
- `packages/vite-plugin-source-attr` (`@click-to-code/vite-plugin-source-attr`): dev-only Vite plugin that injects `data-source="relative/path:line:col"` into `.tsx`, `.jsx`, `.vue`, and `.html` elements.
- `examples/react-vite` and `examples/vue-vite`: sample Vite apps wired with the source-attr plugin.

## Prerequisites

- Node.js 20+
- `pnpm` 9+
- VS Code 1.90+
- Chrome (or Chromium-based browser) 111+ (required for MV3 `world: "MAIN"` content scripts)

## Setup & Build

```bash
pnpm install
./scripts/build.sh
./scripts/test.sh
```

To package installable artifacts (`release/click-to-code-vscode.vsix` and `release/click-to-code-chrome.zip`):

```bash
./scripts/package.sh
```

## Installing the Extensions

### 1. VS Code Extension

- **Quick build & install (recommended):**
  ```bash
  ./scripts/install-vscode.sh
  ```
  Packages `release/click-to-code-vscode.vsix` and installs it via the active VS Code / Antigravity / Cursor CLI (`VSCODE_BIN=code ./scripts/install-vscode.sh` to target a specific editor; `--skip-package` to reuse an existing VSIX). Reload the editor window afterward if updating.
- **From packaged VSIX manually:**
  ```bash
  code --install-extension release/click-to-code-vscode.vsix
  ```
- **From source (Extension Development Host):**
  Open `packages/vscode-extension` in VS Code and press `F5`, or run `code --extensionDevelopmentPath=./packages/vscode-extension .`.

After activation, click the **Click to Code** icon in the VS Code Activity Bar (left sidebar) to inspect status, change host/port/token/highlight duration, and manage project roots.

### 2. Chrome Extension

**Quick dev launch (recommended):**

```bash
./scripts/launch-chrome.sh http://localhost:3000
```

This builds the Chrome extension, creates a gitignored `.chrome-profile/` directory at the repo root if missing, loads `packages/chrome-extension/dist`, and launches Chrome.

**Manual install:**

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select `packages/chrome-extension/dist` (or extract `release/click-to-code-chrome.zip` and load that directory).
4. Reload any already-open dev tabs once so the content scripts attach.

## Usage

1. Start your frontend dev server (for example `pnpm --filter @click-to-code/example-react-vite dev` on `http://localhost:3000`).
2. Verify the Chrome extension badge shows `ON` (green).
3. Press `Alt+Shift+C` (or click the extension toolbar icon and click **Pick Element**).
4. Hover over elements to preview their resolved source location, then click an element. Press `Esc` to cancel.
5. VS Code opens the file, scrolls to the range, and highlights the line temporarily.

## Multiple Project Roots

When working in a monorepo with multiple frontends (for example `./frontend` and `./admin-dashboard`), both apps often contain identically named files such as `src/App.tsx`.

In the VS Code **Click to Code** sidebar under **Project Roots**:

1. Click **+ Add Folder** and choose `./frontend`, then set its origin pattern to `localhost:3000`.
2. Click **+ Add Folder** and choose `./admin-dashboard`, then set its origin pattern to `localhost:3001`.

Routing precedence:
1. Browser page `origin` matched against enabled root `originPattern` (exact host:port, full `http(s)://...`, or `*` wildcards).
2. Absolute file path inside an enabled root.
3. Relative file path present in exactly one enabled root.
4. Multiple matches prompt a VS Code quick-pick selector.

Paths outside enabled roots (including `../` traversal) are rejected. When the roots list is empty, open VS Code workspace folders are used automatically.

## Listening on `0.0.0.0` (LAN / Remote Browser)

1. Open the **Click to Code** sidebar in VS Code.
2. Set **Listening Address** to `0.0.0.0` (or a specific LAN IP).
3. Copy the auto-generated **Shared Token** (required whenever the host is non-loopback; clients without a valid token receive HTTP 401).
4. Click **Apply & Restart**.
5. In the Chrome extension popup, set **VS Code Host** to your workstation's IP, paste the **Shared Token**, add your dev server's hostname under **Enabled Page Hosts** if not `localhost`, and click **Save & Reconnect**.

Note: WebSocket traffic uses unencrypted `ws://`; only bind non-loopback addresses on trusted networks.

## Vite Source Attribute Plugin

React 19 removed `_debugSource` from fibers, and Vue 3 dev mode exposes component `__file` without exact line/column numbers. Add `@click-to-code/vite-plugin-source-attr` to your `vite.config.ts` for exact line and column mapping:

```ts
import { sourceAttrPlugin } from "@click-to-code/vite-plugin-source-attr";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sourceAttrPlugin(), react()],
});
```

The plugin sets `apply: "serve"` and `enforce: "pre"`, so it runs before framework transforms during `vite dev` and is a complete no-op during `vite build`.

## Supported Frameworks & Limitations

| Source | Support | Notes |
| --- | --- | --- |
| `data-source` attribute (`vite-plugin-source-attr`) | Exact file, start & end line/col | Optional Vite dev plugin for `.tsx`, `.jsx`, `.vue`, and `.html` (gives full opening-to-closing multiline highlights). |
| React <= 18 (dev build, zero plugin) | File, line, column | Reads `_debugSource` from React fibers via the MAIN-world bridge. |
| React 19 (dev build, zero plugin) | File, line, column | Reads `_debugStack` from React 19 fibers (add `vite-plugin-source-attr` if you also want full multiline end-line highlighting). |
| Vue 2 / Vue 3 (dev build, zero plugin) | File (exact range with Vite plugin) | Reads `__file` from `__vueParentComponent` / `__vue__`. |
| Vanilla HTML / any uninstrumented app (zero plugin) | Best-effort element range | Falls back to matching clicked tag, `id`, classes, attributes, text, and `pagePath` against project root source files (see `examples/vanilla-html`). |
| Production sites | Not supported | Minified production builds strip source metadata. |

### Known Limitations

- Designed for local development builds, not arbitrary production websites.
- Uses plain `ws://` without TLS; restrict `0.0.0.0` binding to trusted local networks and keep the shared token private.
- After installing or reloading the Chrome extension, existing browser tabs must be refreshed once for content scripts to inject.
