import type { RevealMessage } from "@click-to-code/protocol";
import * as vscode from "vscode";
import { CodeHighlighter } from "./code-highlighter.js";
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
  highlightDurationMs: number;
}

/**
 * Reads current Click to Code settings from VS Code workspace configuration.
 *
 * @returns Normalized host, port, and highlight duration values.
 */
function readSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    host: config.get<string>("host", DEFAULT_HOST),
    port: config.get<number>("port", DEFAULT_PORT),
    highlightDurationMs: config.get<number>(
      "highlightDurationMs",
      DEFAULT_HIGHLIGHT_DURATION_MS,
    ),
  };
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
 * server and registering the restart command and status bar indicator.
 *
 * @param context - VS Code extension lifecycle context.
 */
export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const highlighter = new CodeHighlighter();
  const statusBar = new ServerStatusBar(RESTART_COMMAND);

  const server = new RevealServer({
    onStateChange: (snapshot) => {
      statusBar.update(snapshot);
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
    try {
      await server.restart(settings.host, settings.port);
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      void vscode.window.showErrorMessage(
        `Click to Code failed to listen on ${settings.host}:${settings.port}: ${reason}`,
      );
    }
  };

  const restartDisposable = vscode.commands.registerCommand(RESTART_COMMAND, async () => {
    await startFromConfig();
  });

  const configChangeDisposable = vscode.workspace.onDidChangeConfiguration((event) => {
    if (
      event.affectsConfiguration(`${CONFIG_SECTION}.host`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.port`)
    ) {
      void startFromConfig();
    }
  });

  context.subscriptions.push(
    highlighter,
    statusBar,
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
