import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { isLoopbackHost, validateServerConfig } from "./network-config.js";
import { PanelMessageType } from "./panel-message-type.js";
import type { ServerSnapshot } from "./reveal-server.js";

/**
 * State payload pushed from the extension host into the side panel webview.
 */
export interface ControlPanelState {
  host: string;
  port: number;
  token: string;
  snapshot: ServerSnapshot;
  validationError?: string;
}

/**
 * Callbacks invoked when the user interacts with the side panel controls.
 */
export interface ControlPanelHandlers {
  getState: () => ControlPanelState;
  onApplyServer: (host: string, port: number, token: string) => Promise<void>;
  onStartServer: () => Promise<void>;
  onStopServer: () => Promise<void>;
  onRegenerateToken: () => Promise<string>;
}

interface IncomingPanelMessage {
  type: PanelMessageType;
  host?: string;
  port?: number;
  token?: string;
}

/**
 * Renders the Click to Code side panel inside the VS Code Activity Bar.
 */
export class ControlPanelViewProvider implements vscode.WebviewViewProvider {
  public static readonly VIEW_ID = "clickToCode.controlPanel";

  private view: vscode.WebviewView | undefined;
  private validationError: string | undefined;
  private readonly handlers: ControlPanelHandlers;

  constructor(handlers: ControlPanelHandlers) {
    this.handlers = handlers;
  }

  /**
   * Initializes the webview panel when opened in the sidebar.
   *
   * @param webviewView - VS Code webview container instance.
   */
  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
    };
    webviewView.webview.html = this.renderHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage((raw: IncomingPanelMessage) => {
      void this.handleWebviewMessage(raw);
    });

    webviewView.onDidDispose(() => {
      if (this.view === webviewView) {
        this.view = undefined;
      }
    });

    this.postState();
  }

  /**
   * Pushes the latest server configuration and runtime status to the webview.
   */
  public postState(): void {
    if (!this.view) {
      return;
    }
    const baseState = this.handlers.getState();
    const state: ControlPanelState = {
      ...baseState,
      validationError: this.validationError,
    };
    void this.view.webview.postMessage({
      type: PanelMessageType.StateUpdate,
      state,
    });
  }

  private async handleWebviewMessage(message: IncomingPanelMessage): Promise<void> {
    switch (message.type) {
      case PanelMessageType.Ready:
        this.postState();
        break;
      case PanelMessageType.ApplyServer: {
        const host = String(message.host ?? "").trim();
        const port = Number(message.port);
        const token = String(message.token ?? "").trim();
        const check = validateServerConfig(host, port, token);
        if (!check.ok) {
          this.validationError = check.error;
          this.postState();
          return;
        }
        this.validationError = undefined;
        await this.handlers.onApplyServer(host, port, token);
        this.postState();
        break;
      }
      case PanelMessageType.StartServer:
        this.validationError = undefined;
        await this.handlers.onStartServer();
        this.postState();
        break;
      case PanelMessageType.StopServer:
        this.validationError = undefined;
        await this.handlers.onStopServer();
        this.postState();
        break;
      case PanelMessageType.RegenerateToken:
        this.validationError = undefined;
        await this.handlers.onRegenerateToken();
        this.postState();
        break;
      case PanelMessageType.CopyToken: {
        const { token } = this.handlers.getState();
        await vscode.env.clipboard.writeText(token);
        void vscode.window.showInformationMessage("Click to Code token copied to clipboard.");
        break;
      }
      default:
        break;
    }
  }

  private renderHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString("hex");
    const msgTypes = JSON.stringify(PanelMessageType);
    const isInitialNonLoopback = !isLoopbackHost(this.handlers.getState().host);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      padding: 12px;
      margin: 0;
    }
    .section {
      margin-bottom: 16px;
    }
    .section-title {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--vscode-descriptionForeground);
      margin: 0 0 8px 0;
    }
    .status-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 8px;
      border-radius: 4px;
      background: var(--vscode-editorWidget-background);
      border: 1px solid var(--vscode-widget-border, transparent);
      margin-bottom: 10px;
    }
    .badge {
      font-weight: 600;
      text-transform: uppercase;
      font-size: 11px;
    }
    .badge-listening, .badge-connected { color: var(--vscode-testing-iconPassed, #4caf50); }
    .badge-stopped { color: var(--vscode-descriptionForeground); }
    .badge-error { color: var(--vscode-errorForeground); }
    .banner {
      padding: 8px;
      border-radius: 4px;
      margin-bottom: 10px;
      font-size: 12px;
      line-height: 1.4;
      display: none;
    }
    .banner.visible { display: block; }
    .banner-warning {
      background: var(--vscode-inputValidation-warningBackground);
      border: 1px solid var(--vscode-inputValidation-warningBorder);
      color: var(--vscode-inputValidation-warningForeground, var(--vscode-foreground));
    }
    .banner-error {
      background: var(--vscode-inputValidation-errorBackground);
      border: 1px solid var(--vscode-inputValidation-errorBorder);
      color: var(--vscode-inputValidation-errorForeground, var(--vscode-foreground));
    }
    label {
      display: block;
      margin-bottom: 4px;
      font-size: 12px;
    }
    input[type="text"], input[type="number"] {
      width: 100%;
      box-sizing: border-box;
      padding: 5px 7px;
      margin-bottom: 10px;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      border-radius: 2px;
    }
    .row {
      display: flex;
      gap: 6px;
      margin-bottom: 8px;
    }
    button {
      flex: 1;
      padding: 6px 10px;
      border: none;
      border-radius: 2px;
      cursor: pointer;
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }
    button:hover {
      background: var(--vscode-button-hoverBackground);
    }
    button.secondary {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
    }
    button.secondary:hover {
      background: var(--vscode-button-secondaryHoverBackground);
    }
    .hint {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      margin: -6px 0 10px 0;
    }
  </style>
</head>
<body>
  <div class="section">
    <h3 class="section-title">WebSocket Server</h3>
    <div class="status-row">
      <span id="statusBadge" class="badge badge-stopped">Stopped</span>
      <span id="statusDetail"></span>
    </div>

    <div id="warningBanner" class="banner banner-warning ${isInitialNonLoopback ? "visible" : ""}">
      Non-loopback host exposes this unencrypted ws:// server to your LAN. Clients must provide the shared token below.
    </div>
    <div id="errorBanner" class="banner banner-error"></div>

    <label for="hostInput">Listening Address</label>
    <input id="hostInput" type="text" placeholder="127.0.0.1 or 0.0.0.0" />

    <label for="portInput">Port</label>
    <input id="portInput" type="number" min="1" max="65535" />

    <label for="tokenInput">Shared Token</label>
    <input id="tokenInput" type="text" placeholder="Required for non-loopback hosts" />
    <div class="hint">Required when host is not loopback (e.g. 0.0.0.0).</div>

    <div class="row">
      <button id="copyTokenBtn" class="secondary" type="button">Copy Token</button>
      <button id="regenTokenBtn" class="secondary" type="button">Regenerate</button>
    </div>

    <div class="row">
      <button id="applyBtn" type="button">Apply &amp; Restart</button>
    </div>
    <div class="row">
      <button id="startBtn" class="secondary" type="button">Start</button>
      <button id="stopBtn" class="secondary" type="button">Stop</button>
    </div>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const MSG = ${msgTypes};

    const statusBadge = document.getElementById("statusBadge");
    const statusDetail = document.getElementById("statusDetail");
    const warningBanner = document.getElementById("warningBanner");
    const errorBanner = document.getElementById("errorBanner");
    const hostInput = document.getElementById("hostInput");
    const portInput = document.getElementById("portInput");
    const tokenInput = document.getElementById("tokenInput");

    function isLoopback(host) {
      const value = (host || "").trim().toLowerCase();
      return value === "localhost" || value === "::1" || value === "[::1]" || value.startsWith("127.");
    }

    function updateWarning() {
      const host = hostInput.value;
      warningBanner.classList.toggle("visible", host.trim().length > 0 && !isLoopback(host));
    }

    hostInput.addEventListener("input", updateWarning);

    document.getElementById("applyBtn").addEventListener("click", () => {
      vscode.postMessage({
        type: MSG.ApplyServer,
        host: hostInput.value,
        port: Number(portInput.value),
        token: tokenInput.value,
      });
    });

    document.getElementById("startBtn").addEventListener("click", () => {
      vscode.postMessage({ type: MSG.StartServer });
    });

    document.getElementById("stopBtn").addEventListener("click", () => {
      vscode.postMessage({ type: MSG.StopServer });
    });

    document.getElementById("regenTokenBtn").addEventListener("click", () => {
      vscode.postMessage({ type: MSG.RegenerateToken });
    });

    document.getElementById("copyTokenBtn").addEventListener("click", () => {
      vscode.postMessage({ type: MSG.CopyToken });
    });

    window.addEventListener("message", (event) => {
      const payload = event.data;
      if (!payload || payload.type !== MSG.StateUpdate) {
        return;
      }
      const state = payload.state;
      if (document.activeElement !== hostInput) {
        hostInput.value = state.host;
      }
      if (document.activeElement !== portInput) {
        portInput.value = String(state.port);
      }
      if (document.activeElement !== tokenInput) {
        tokenInput.value = state.token;
      }
      updateWarning();

      const snap = state.snapshot;
      statusBadge.className = "badge badge-" + snap.state;
      statusBadge.textContent = snap.state === "connected"
        ? "Connected (" + snap.clientCount + ")"
        : snap.state;
      statusDetail.textContent = snap.state === "stopped"
        ? ""
        : "ws://" + snap.host + ":" + snap.port;

      const errText = state.validationError || snap.errorMessage || "";
      errorBanner.textContent = errText;
      errorBanner.classList.toggle("visible", errText.length > 0);
    });

    vscode.postMessage({ type: MSG.Ready });
  </script>
</body>
</html>`;
  }
}
