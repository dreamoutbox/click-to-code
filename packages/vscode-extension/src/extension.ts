import type { RevealMessage } from "@click-to-code/protocol";
import * as vscode from "vscode";
import { CodeHighlighter } from "./code-highlighter.js";
import { ControlPanelViewProvider } from "./control-panel-view.js";
import { generateAuthToken, validateServerConfig } from "./network-config.js";
import { resolveWorkspaceFile } from "./path-resolver.js";
import { RevealServer, type RevealHandlerResult } from "./reveal-server.js";
import { ServerStatusBar } from "./status-bar.js";

const CONFIG_SECTION = "clickToCode";
const RESTART_COMMAND = "clickToCode.restartServer";
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 9123;
const DEFAULT_HIGHLIGHT_DURATION_MS = 2500;

let activeServer: RevealServer | undefined;

interface ExtensionSettings {
  host: string;
  port: number;
  token: string;
  highlightDurationMs: number;
}

/**
 * Reads current Click to Code settings from VS Code configuration.
 *
 * @returns Normalized host, port, token, and highlight duration values.
 */
function readSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    host: config.get<string>("host", DEFAULT_HOST),
    port: config.get<number>("port", DEFAULT_PORT),
    token: config.get<string>("token", ""),
    highlightDurationMs: config.get<number>(
      "highlightDurationMs",
      DEFAULT_HIGHLIGHT_DURATION_MS,
    ),
  };
}

/**
 * Ensures a shared token exists in global settings so switching to 0.0.0.0
 * immediately has an auto-generated secret ready.
 *
 * @returns Existing or newly generated token string.
 */
async function ensureAuthToken(): Promise<string> {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const existing = config.get<string>("token", "").trim();
  if (existing.length > 0) {
    return existing;
  }
  const generated = generateAuthToken();
  await config.update("token", generated, vscode.ConfigurationTarget.Global);
  return generated;
}

/**
 * Returns the list of currently open workspace folder paths on disk.
 *
 * @returns Array of filesystem paths.
 */
function getWorkspaceRoots(): string[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.map((folder) => folder.uri.fsPath);
}

/**
 * Activates the Click to Code VS Code extension, starting the local WebSocket
 * server and registering the activity bar control panel and status bar item.
 *
 * @param context - VS Code extension lifecycle context.
 */
export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const highlighter = new CodeHighlighter();
  const statusBar = new ServerStatusBar(RESTART_COMMAND);
  let suppressConfigRestart = false;
  const stateListeners: Array<() => void> = [];

  await ensureAuthToken();

  const server = new RevealServer({
    onStateChange: (snapshot) => {
      statusBar.update(snapshot);
      for (const listener of stateListeners) {
        listener();
      }
    },
    onReveal: async (message: RevealMessage): Promise<RevealHandlerResult> => {
      const resolution = resolveWorkspaceFile(message.file, getWorkspaceRoots());
      if (!resolution.ok) {
        return resolution;
      }

      const settings = readSettings();
      await highlighter.revealAndHighlight(
        resolution.filePath,
        message,
        settings.highlightDurationMs,
      );
      return { ok: true, file: resolution.filePath };
    },
  });

  activeServer = server;

  const startFromConfig = async (): Promise<void> => {
    const settings = readSettings();
    const validation = validateServerConfig(settings.host, settings.port, settings.token);
    if (!validation.ok) {
      void vscode.window.showErrorMessage(`Click to Code: ${validation.error}`);
      return;
    }

    try {
      await server.restart(settings.host, settings.port, settings.token);
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        `Click to Code failed to listen on ${settings.host}:${settings.port}: ${reason}`,
      );
    }
  };

  const panelProvider = new ControlPanelViewProvider({
    getState: () => {
      const settings = readSettings();
      return {
        host: settings.host,
        port: settings.port,
        token: settings.token,
        snapshot: server.getSnapshot(),
      };
    },
    onApplyServer: async (host, port, token) => {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      suppressConfigRestart = true;
      try {
        await config.update("host", host, vscode.ConfigurationTarget.Global);
        await config.update("port", port, vscode.ConfigurationTarget.Global);
        await config.update("token", token, vscode.ConfigurationTarget.Global);
      } finally {
        suppressConfigRestart = false;
      }
      await startFromConfig();
    },
    onStartServer: async () => {
      await startFromConfig();
    },
    onStopServer: async () => {
      await server.stop();
    },
    onRegenerateToken: async () => {
      const nextToken = generateAuthToken();
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      suppressConfigRestart = true;
      try {
        await config.update("token", nextToken, vscode.ConfigurationTarget.Global);
      } finally {
        suppressConfigRestart = false;
      }
      await startFromConfig();
      return nextToken;
    },
  });
  stateListeners.push(() => panelProvider.postState());

  const panelDisposable = vscode.window.registerWebviewViewProvider(
    ControlPanelViewProvider.VIEW_ID,
    panelProvider,
  );

  const restartDisposable = vscode.commands.registerCommand(RESTART_COMMAND, async () => {
    await startFromConfig();
  });

  const configChangeDisposable = vscode.workspace.onDidChangeConfiguration((event) => {
    if (suppressConfigRestart) {
      return;
    }
    if (
      event.affectsConfiguration(`${CONFIG_SECTION}.host`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.port`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.token`)
    ) {
      void startFromConfig();
    }
  });

  context.subscriptions.push(
    highlighter,
    statusBar,
    panelDisposable,
    restartDisposable,
    configChangeDisposable,
    {
      dispose: () => {
        void server.stop();
      },
    },
  );

  statusBar.update(server.getSnapshot());
  await startFromConfig();
}

/**
 * Stops the active WebSocket server when VS Code deactivates the extension.
 */
export async function deactivate(): Promise<void> {
  if (activeServer !== undefined) {
    await activeServer.stop();
    activeServer = undefined;
  }
}
