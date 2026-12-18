import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import type { CommandSuggestion } from "./command-catalog.js";
import { isLoopbackHost, validateServerConfig } from "./network-config.js";
import { PanelMessageType } from "./panel-message-type.js";
import type { ProjectRoot } from "./project-root.js";
import type { ServerSnapshot } from "./reveal-server.js";

/**
 * State payload pushed from the extension host into the side panel webview.
 */
export interface ControlPanelState {
  host: string;
  port: number;
  token: string;
  highlightDurationMs: number;
  autoAddToChat: boolean;
  aiChatCommand: string;
  autoSendCommentsToChat: boolean;
  commentsText: string;
  commentsRevision: number;
  autoDiscoverProjects: boolean;
  roots: ProjectRoot[];
  snapshot: ServerSnapshot;
  validationError?: string;
}

/**
 * Callbacks invoked when the user interacts with the side panel controls.
 */
export interface ControlPanelHandlers {
  getState: () => ControlPanelState;
  onApplyServer: (
    host: string,
    port: number,
    token: string,
    highlightDurationMs: number,
  ) => Promise<void>;
  onStartServer: () => Promise<void>;
  onStopServer: () => Promise<void>;
  onRegenerateToken: () => Promise<string>;
  onAddRoot: () => Promise<void>;
  onRemoveRoot: (id: string) => Promise<void>;
  onUpdateRoot: (
    id: string,
    name: string,
    path: string,
    originPattern: string,
  ) => Promise<void>;
  onToggleRoot: (id: string, enabled: boolean) => Promise<void>;
  onDiscoverProjects: () => Promise<void>;
  onUpdateAutoDiscover: (enabled: boolean) => Promise<void>;
  onUpdateAiChat: (autoAddToChat: boolean, aiChatCommand: string) => Promise<void>;
  onSearchCommands: (query: string) => Promise<CommandSuggestion[]>;
  onUpdateCommentsText: (text: string) => Promise<void>;
  onUpdateAutoSendComments: (enabled: boolean) => Promise<void>;
  onSendCommentsToChat: (text: string) => Promise<void>;
  onClearComments: () => Promise<void>;
}

interface IncomingPanelMessage {
  type: PanelMessageType;
  host?: string;
  port?: number;
  token?: string;
  highlightDurationMs?: number;
  id?: string;
  name?: string;
  path?: string;
  originPattern?: string;
  enabled?: boolean;
  autoAddToChat?: boolean;
  aiChatCommand?: string;
  query?: string;
  commentsText?: string;
  autoSendCommentsToChat?: boolean;
  autoDiscoverProjects?: boolean;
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
   * Pushes the latest server configuration, AI chat settings, project roots,
   * and runtime status to the webview.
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
        const duration = Number(message.highlightDurationMs);
        const check = validateServerConfig(host, port, token);
        if (!check.ok) {
          this.validationError = check.error;
          this.postState();
          return;
        }
        if (!Number.isInteger(duration) || duration < 200 || duration > 30000) {
          this.validationError = "Highlight duration must be between 200 and 30000 ms";
          this.postState();
          return;
        }
        this.validationError = undefined;
        await this.handlers.onApplyServer(host, port, token, duration);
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
      case PanelMessageType.UpdateAiChat: {
        await this.handlers.onUpdateAiChat(
          Boolean(message.autoAddToChat),
          String(message.aiChatCommand ?? "").trim(),
        );
        this.postState();
        break;
      }
      case PanelMessageType.SearchCommands: {
        const query = String(message.query ?? "");
        const suggestions = await this.handlers.onSearchCommands(query);
        if (this.view) {
          void this.view.webview.postMessage({
            type: PanelMessageType.CommandSuggestions,
            query,
            suggestions,
          });
        }
        break;
      }
      case PanelMessageType.UpdateCommentsText: {
        await this.handlers.onUpdateCommentsText(String(message.commentsText ?? ""));
        break;
      }
      case PanelMessageType.UpdateAutoSendComments: {
        await this.handlers.onUpdateAutoSendComments(
          Boolean(message.autoSendCommentsToChat),
        );
        this.postState();
        break;
      }
      case PanelMessageType.SendCommentsToChat: {
        const text = String(message.commentsText ?? "");
        await this.handlers.onUpdateCommentsText(text);
        await this.handlers.onSendCommentsToChat(text);
        break;
      }
      case PanelMessageType.CopyComments: {
        const text = String(message.commentsText ?? this.handlers.getState().commentsText);
        await vscode.env.clipboard.writeText(text);
        void vscode.window.showInformationMessage("Saved comments copied to clipboard.");
        break;
      }
      case PanelMessageType.ClearComments: {
        await this.handlers.onClearComments();
        this.postState();
        break;
      }
      case PanelMessageType.AddRoot:
        await this.handlers.onAddRoot();
        this.postState();
        break;
      case PanelMessageType.RemoveRoot:
        if (typeof message.id === "string") {
          await this.handlers.onRemoveRoot(message.id);
          this.postState();
        }
        break;
      case PanelMessageType.UpdateRoot:
        if (typeof message.id === "string") {
          await this.handlers.onUpdateRoot(
            message.id,
            String(message.name ?? ""),
            String(message.path ?? ""),
            String(message.originPattern ?? ""),
          );
          this.postState();
        }
        break;
      case PanelMessageType.ToggleRoot:
        if (typeof message.id === "string") {
          await this.handlers.onToggleRoot(message.id, Boolean(message.enabled));
          this.postState();
        }
        break;
      case PanelMessageType.DiscoverProjects:
        await this.handlers.onDiscoverProjects();
        this.postState();
        break;
      case PanelMessageType.UpdateAutoDiscover:
        await this.handlers.onUpdateAutoDiscover(Boolean(message.autoDiscoverProjects));
        this.postState();
        break;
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
      margin-bottom: 18px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
    }
    .section:last-child {
      border-bottom: none;
    }
    .section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 8px;
    }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .section-title {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--vscode-descriptionForeground);
      margin: 0;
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
    .checkbox-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 10px;
      cursor: pointer;
      user-select: none;
    }
    .checkbox-row label {
      margin: 0;
      cursor: pointer;
    }
    input[type="text"], input[type="number"], textarea {
      width: 100%;
      box-sizing: border-box;
      padding: 5px 7px;
      margin-bottom: 8px;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      border-radius: 2px;
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }
    textarea {
      resize: vertical;
      min-height: 110px;
      line-height: 1.4;
    }
    input.mono, textarea.mono {
      font-family: var(--vscode-editor-font-family);
      font-size: 12px;
    }
    .row {
      display: flex;
      gap: 6px;
      margin-bottom: 8px;
    }
    button {
      flex: 1;
      padding: 5px 8px;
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
    button.compact {
      flex: 0 0 auto;
      padding: 3px 8px;
      font-size: 11px;
    }
    .hint {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      margin: -4px 0 8px 0;
      line-height: 1.35;
    }
    .combobox {
      position: relative;
      margin-bottom: 8px;
    }
    .combobox input[type="text"] {
      margin-bottom: 0;
    }
    .dropdown {
      display: none;
      position: absolute;
      left: 0;
      right: 0;
      top: calc(100% + 2px);
      max-height: 220px;
      overflow-y: auto;
      z-index: 50;
      background: var(--vscode-dropdown-background, var(--vscode-editorWidget-background));
      border: 1px solid var(--vscode-focusBorder, var(--vscode-widget-border));
      border-radius: 2px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    }
    .dropdown.open {
      display: block;
    }
    .dropdown-item {
      padding: 6px 8px;
      cursor: pointer;
      border-bottom: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.15));
    }
    .dropdown-item:last-child {
      border-bottom: none;
    }
    .dropdown-item:hover,
    .dropdown-item.active {
      background: var(--vscode-list-activeSelectionBackground);
      color: var(--vscode-list-activeSelectionForeground);
    }
    .dropdown-title {
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dropdown-meta {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      opacity: 0.85;
      margin-top: 2px;
    }
    .dropdown-id {
      font-family: var(--vscode-editor-font-family);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dropdown-source {
      flex-shrink: 0;
      font-size: 10px;
      opacity: 0.8;
    }
    .dropdown-empty {
      padding: 8px;
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
    }
    .root-card {
      padding: 8px;
      border-radius: 4px;
      background: var(--vscode-editorWidget-background);
      border: 1px solid var(--vscode-widget-border, rgba(128, 128, 128, 0.25));
      margin-bottom: 8px;
    }
    .root-card.disabled {
      opacity: 0.6;
    }
    .root-top {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 6px;
    }
    .root-top input[type="text"] {
      margin-bottom: 0;
    }
    .empty-roots {
      font-size: 12px;
      color: var(--vscode-descriptionForeground);
      padding: 8px;
      border: 1px dashed var(--vscode-widget-border, rgba(128, 128, 128, 0.35));
      border-radius: 4px;
    }
  </style>
</head>
<body>
  <div class="section">
    <div class="section-header">
      <h3 class="section-title">WebSocket Server</h3>
    </div>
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

    <label for="durationInput">Highlight Duration (ms)</label>
    <input id="durationInput" type="number" min="200" max="30000" step="100" />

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

  <div class="section">
    <div class="section-header">
      <h3 class="section-title">AI Chat</h3>
    </div>
    <div class="checkbox-row">
      <input id="autoAddToChatCheckbox" type="checkbox" />
      <label for="autoAddToChatCheckbox">Auto add to AI chat</label>
    </div>

    <label for="aiChatCommandInput">Command to run after highlight</label>
    <div class="combobox">
      <input
        id="aiChatCommandInput"
        class="mono"
        type="text"
        autocomplete="off"
        placeholder="Search command (e.g. add selection, antigravity.insertSnippet)"
      />
      <div id="commandDropdown" class="dropdown"></div>
    </div>
    <div class="hint">
      Runs automatically after selecting highlighted code. Example: antigravity.insertSnippet.
    </div>
    <div class="row">
      <button id="saveAiChatBtn" class="secondary" type="button">Save Command</button>
    </div>
  </div>

  <div class="section">
    <div class="section-header">
      <h3 class="section-title">Saved Comments</h3>
    </div>
    <div class="checkbox-row">
      <input id="autoSendCommentsCheckbox" type="checkbox" />
      <label for="autoSendCommentsCheckbox">Auto send to AI chat when saved</label>
    </div>
    <textarea
      id="commentsTextarea"
      class="mono"
      rows="7"
      placeholder="Comments saved from Chrome Comment Mode will appear here..."
    ></textarea>
    <div class="row">
      <button id="sendCommentsBtn" type="button">Send to AI Chat</button>
    </div>
    <div class="row">
      <button id="copyCommentsBtn" class="secondary" type="button">Copy</button>
      <button id="clearCommentsBtn" class="secondary" type="button">Clear</button>
    </div>
  </div>

  <div class="section">
    <div class="section-header">
      <h3 class="section-title">Project Roots</h3>
      <div class="header-actions">
        <button id="discoverProjectsBtn" class="compact secondary" type="button">Discover</button>
        <button id="addRootBtn" class="compact" type="button">+ Add Folder</button>
      </div>
    </div>
    <div class="checkbox-row">
      <input id="autoDiscoverCheckbox" type="checkbox" checked />
      <label for="autoDiscoverCheckbox">Auto discover frontend projects</label>
    </div>
    <div class="hint">
      Map multiple frontends (e.g. ./frontend, ./admin-dashboard) using optional origin patterns like localhost:3000. When empty, open workspace folders are used.
    </div>
    <div id="rootsList"></div>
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
    const durationInput = document.getElementById("durationInput");
    const tokenInput = document.getElementById("tokenInput");
    const autoAddToChatCheckbox = document.getElementById("autoAddToChatCheckbox");
    const aiChatCommandInput = document.getElementById("aiChatCommandInput");
    const commandDropdown = document.getElementById("commandDropdown");
    const autoSendCommentsCheckbox = document.getElementById("autoSendCommentsCheckbox");
    const commentsTextarea = document.getElementById("commentsTextarea");
    const autoDiscoverCheckbox = document.getElementById("autoDiscoverCheckbox");
    const rootsList = document.getElementById("rootsList");

    let currentSuggestions = [];
    let activeSuggestionIndex = -1;
    let searchTimer = null;
    let lastRenderedRootIds = "";
    let lastCommentsRevision = -1;

    function isLoopback(host) {
      const value = (host || "").trim().toLowerCase();
      return value === "localhost" || value === "::1" || value === "[::1]" || value.startsWith("127.");
    }

    function updateWarning() {
      const host = hostInput.value;
      warningBanner.classList.toggle("visible", host.trim().length > 0 && !isLoopback(host));
    }

    function postAiChatUpdate() {
      vscode.postMessage({
        type: MSG.UpdateAiChat,
        autoAddToChat: autoAddToChatCheckbox.checked,
        aiChatCommand: aiChatCommandInput.value.trim(),
      });
    }

    function requestCommandSearch(query) {
      if (searchTimer !== null) {
        clearTimeout(searchTimer);
      }
      searchTimer = setTimeout(() => {
        vscode.postMessage({
          type: MSG.SearchCommands,
          query,
        });
      }, 60);
    }

    function closeDropdown() {
      commandDropdown.classList.remove("open");
      activeSuggestionIndex = -1;
    }

    function selectSuggestion(item) {
      aiChatCommandInput.value = item.id;
      closeDropdown();
      postAiChatUpdate();
    }

    function renderDropdown(suggestions) {
      currentSuggestions = suggestions || [];
      activeSuggestionIndex = currentSuggestions.length > 0 ? 0 : -1;
      commandDropdown.innerHTML = "";

      if (currentSuggestions.length === 0) {
        const empty = document.createElement("div");
        empty.className = "dropdown-empty";
        empty.textContent = "No matching commands found";
        commandDropdown.appendChild(empty);
        commandDropdown.classList.add("open");
        return;
      }

      currentSuggestions.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = index === activeSuggestionIndex ? "dropdown-item active" : "dropdown-item";

        const titleEl = document.createElement("div");
        titleEl.className = "dropdown-title";
        titleEl.textContent = item.title || item.id;

        const metaEl = document.createElement("div");
        metaEl.className = "dropdown-meta";

        const idEl = document.createElement("span");
        idEl.className = "dropdown-id";
        idEl.textContent = item.id;

        metaEl.appendChild(idEl);

        if (item.source) {
          const sourceEl = document.createElement("span");
          sourceEl.className = "dropdown-source";
          sourceEl.textContent = item.source;
          metaEl.appendChild(sourceEl);
        }

        row.appendChild(titleEl);
        row.appendChild(metaEl);

        // Use mousedown so selecting runs before input blur closes the dropdown.
        row.addEventListener("mousedown", (event) => {
          event.preventDefault();
          selectSuggestion(item);
        });

        commandDropdown.appendChild(row);
      });

      commandDropdown.classList.add("open");
    }

    function updateActiveDropdownItem() {
      const items = commandDropdown.querySelectorAll(".dropdown-item");
      items.forEach((el, index) => {
        const isActive = index === activeSuggestionIndex;
        el.classList.toggle("active", isActive);
        if (isActive) {
          el.scrollIntoView({ block: "nearest" });
        }
      });
    }

    hostInput.addEventListener("input", updateWarning);

    autoAddToChatCheckbox.addEventListener("change", () => {
      postAiChatUpdate();
    });

    aiChatCommandInput.addEventListener("focus", () => {
      requestCommandSearch(aiChatCommandInput.value);
    });

    aiChatCommandInput.addEventListener("input", () => {
      requestCommandSearch(aiChatCommandInput.value);
    });

    aiChatCommandInput.addEventListener("blur", () => {
      closeDropdown();
    });

    aiChatCommandInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeDropdown();
        return;
      }
      if (!commandDropdown.classList.contains("open")) {
        if (event.key === "Enter") {
          postAiChatUpdate();
        }
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (currentSuggestions.length > 0) {
          activeSuggestionIndex = (activeSuggestionIndex + 1) % currentSuggestions.length;
          updateActiveDropdownItem();
        }
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (currentSuggestions.length > 0) {
          activeSuggestionIndex =
            (activeSuggestionIndex - 1 + currentSuggestions.length) % currentSuggestions.length;
          updateActiveDropdownItem();
        }
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (activeSuggestionIndex >= 0 && currentSuggestions[activeSuggestionIndex]) {
          selectSuggestion(currentSuggestions[activeSuggestionIndex]);
        } else {
          closeDropdown();
          postAiChatUpdate();
        }
      }
    });

    document.getElementById("saveAiChatBtn").addEventListener("click", () => {
      closeDropdown();
      postAiChatUpdate();
    });

    autoSendCommentsCheckbox.addEventListener("change", () => {
      vscode.postMessage({
        type: MSG.UpdateAutoSendComments,
        autoSendCommentsToChat: autoSendCommentsCheckbox.checked,
      });
    });

    commentsTextarea.addEventListener("input", () => {
      vscode.postMessage({
        type: MSG.UpdateCommentsText,
        commentsText: commentsTextarea.value,
      });
    });

    document.getElementById("sendCommentsBtn").addEventListener("click", () => {
      vscode.postMessage({
        type: MSG.SendCommentsToChat,
        commentsText: commentsTextarea.value,
      });
    });

    document.getElementById("copyCommentsBtn").addEventListener("click", () => {
      vscode.postMessage({
        type: MSG.CopyComments,
        commentsText: commentsTextarea.value,
      });
    });

    document.getElementById("clearCommentsBtn").addEventListener("click", () => {
      commentsTextarea.value = "";
      vscode.postMessage({ type: MSG.ClearComments });
    });

    document.getElementById("applyBtn").addEventListener("click", () => {
      vscode.postMessage({
        type: MSG.ApplyServer,
        host: hostInput.value,
        port: Number(portInput.value),
        highlightDurationMs: Number(durationInput.value),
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

    document.getElementById("addRootBtn").addEventListener("click", () => {
      vscode.postMessage({ type: MSG.AddRoot });
    });

    document.getElementById("discoverProjectsBtn").addEventListener("click", () => {
      vscode.postMessage({ type: MSG.DiscoverProjects });
    });

    autoDiscoverCheckbox.addEventListener("change", () => {
      vscode.postMessage({
        type: MSG.UpdateAutoDiscover,
        autoDiscoverProjects: autoDiscoverCheckbox.checked,
      });
    });

    function renderRoots(roots) {
      rootsList.innerHTML = "";
      lastRenderedRootIds = (roots || []).map((r) => r.id).join(",");

      if (!roots || roots.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-roots";
        empty.textContent = "No custom project roots. Using open workspace folder(s).";
        rootsList.appendChild(empty);
        return;
      }

      for (const root of roots) {
        const card = document.createElement("div");
        card.className = root.enabled ? "root-card" : "root-card disabled";

        const top = document.createElement("div");
        top.className = "root-top";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = Boolean(root.enabled);
        checkbox.title = "Enable or disable this project root";
        checkbox.addEventListener("change", () => {
          checkbox.blur();
          vscode.postMessage({
            type: MSG.ToggleRoot,
            id: root.id,
            enabled: checkbox.checked,
          });
        });

        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.value = root.name;
        nameInput.placeholder = "Root name";

        top.appendChild(checkbox);
        top.appendChild(nameInput);

        const pathInput = document.createElement("input");
        pathInput.type = "text";
        pathInput.className = "mono";
        pathInput.value = root.path;
        pathInput.placeholder = "Project path (e.g. ./frontend)";

        const originInput = document.createElement("input");
        originInput.type = "text";
        originInput.value = root.originPattern || "";
        originInput.placeholder = "Origin pattern (e.g. localhost:3000)";

        const actions = document.createElement("div");
        actions.className = "row";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "secondary";
        saveBtn.textContent = "Save";
        saveBtn.addEventListener("click", () => {
          saveBtn.blur();
          vscode.postMessage({
            type: MSG.UpdateRoot,
            id: root.id,
            name: nameInput.value,
            path: pathInput.value,
            originPattern: originInput.value,
          });
        });

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "secondary";
        removeBtn.textContent = "Remove";
        removeBtn.addEventListener("click", () => {
          removeBtn.blur();
          vscode.postMessage({
            type: MSG.RemoveRoot,
            id: root.id,
          });
        });

        actions.appendChild(saveBtn);
        actions.appendChild(removeBtn);

        card.appendChild(top);
        card.appendChild(pathInput);
        card.appendChild(originInput);
        card.appendChild(actions);
        rootsList.appendChild(card);
      }
    }

    function isEditingRootTextInput() {
      const active = document.activeElement;
      return (
        active !== null &&
        rootsList.contains(active) &&
        active.tagName === "INPUT" &&
        active.type === "text"
      );
    }

    window.addEventListener("message", (event) => {
      const payload = event.data;
      if (!payload) {
        return;
      }

      if (payload.type === MSG.CommandSuggestions) {
        if (document.activeElement === aiChatCommandInput) {
          renderDropdown(payload.suggestions);
        }
        return;
      }

      if (payload.type !== MSG.StateUpdate) {
        return;
      }

      const state = payload.state;
      if (document.activeElement !== hostInput) {
        hostInput.value = state.host;
      }
      if (document.activeElement !== portInput) {
        portInput.value = String(state.port);
      }
      if (document.activeElement !== durationInput) {
        durationInput.value = String(state.highlightDurationMs);
      }
      if (document.activeElement !== tokenInput) {
        tokenInput.value = state.token;
      }
      autoAddToChatCheckbox.checked = Boolean(state.autoAddToChat);
      if (document.activeElement !== aiChatCommandInput) {
        aiChatCommandInput.value = state.aiChatCommand || "";
      }
      autoSendCommentsCheckbox.checked = Boolean(state.autoSendCommentsToChat);
      autoDiscoverCheckbox.checked = state.autoDiscoverProjects !== false;
      if (
        state.commentsRevision !== lastCommentsRevision ||
        document.activeElement !== commentsTextarea
      ) {
        commentsTextarea.value = state.commentsText || "";
        lastCommentsRevision = state.commentsRevision;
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

      const nextRootIds = (state.roots || []).map((r) => r.id).join(",");
      if (!isEditingRootTextInput() || nextRootIds !== lastRenderedRootIds) {
        renderRoots(state.roots);
      }
    });

    vscode.postMessage({ type: MSG.Ready });
  </script>
</body>
</html>`;
  }
}
