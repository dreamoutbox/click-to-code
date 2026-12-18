import { randomUUID } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  ErrorCode,
  MessageType,
  type RevealMessage,
  type SaveCommentsMessage,
  type SearchElementMessage,
} from "@click-to-code/protocol";
import * as vscode from "vscode";
import { CodeHighlighter } from "./code-highlighter.js";
import {
  buildCommandCatalog,
  searchCommandCatalog,
  type CommandSuggestion,
} from "./command-catalog.js";
import { formatSavedComments } from "./comment-formatter.js";
import { ControlPanelViewProvider } from "./control-panel-view.js";
import { findElementInRoots } from "./element-source-finder.js";
import { generateAuthToken, validateServerConfig } from "./network-config.js";
import { detectOriginPatternForDir } from "./port-detector.js";
import { discoverFrontendProjects } from "./project-discoverer.js";
import {
  buildEffectiveRoots,
  normalizeProjectRoots,
  resolveRootAbsolutePath,
  type ProjectRoot,
} from "./project-root.js";
import { RevealServer, type RevealHandlerResult } from "./reveal-server.js";
import { extractOriginHostPort, routeRevealRequest } from "./root-router.js";
import { RouteOutcome } from "./route-outcome.js";
import { ServerStatusBar } from "./status-bar.js";

const CONFIG_SECTION = "clickToCode";
const RESTART_COMMAND = "clickToCode.restartServer";
const ADD_PROJECT_ROOT_COMMAND = "clickToCode.addProjectRoot";
const DISCOVER_PROJECTS_COMMAND = "clickToCode.discoverProjects";
const COMMENTS_STATE_KEY = "clickToCode.savedCommentsText";
const COMMENTS_FILE_NAME = "click-to-code-comments.md";
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 9123;
const DEFAULT_HIGHLIGHT_DURATION_MS = 2500;

let activeServer: RevealServer | undefined;

interface ExtensionSettings {
  host: string;
  port: number;
  token: string;
  roots: ProjectRoot[];
  highlightDurationMs: number;
  autoAddToChat: boolean;
  aiChatCommand: string;
  autoSendCommentsToChat: boolean;
  autoDiscoverProjects: boolean;
}

/**
 * Extracts a localized string field from an extension manifest entry.
 *
 * @param raw - Plain string or `{ value: string }` localized descriptor.
 * @returns String value, or empty string when absent.
 */
function readManifestLabel(raw: unknown): string {
  if (typeof raw === "string") {
    return raw.trim();
  }
  if (raw && typeof raw === "object" && typeof (raw as { value?: unknown }).value === "string") {
    return ((raw as { value: string }).value).trim();
  }
  return "";
}

/**
 * Scans installed VS Code / IDE extensions to gather human-readable titles and
 * sources for contributed commands (matching the Keyboard Shortcuts view).
 *
 * @returns Array of CommandSuggestion metadata entries.
 */
function collectContributedCommands(): CommandSuggestion[] {
  const entries: CommandSuggestion[] = [];

  for (const ext of vscode.extensions.all) {
    const pkg = ext.packageJSON as
      | {
          displayName?: unknown;
          name?: unknown;
          contributes?: { commands?: unknown };
        }
      | undefined;
    const rawCommands = pkg?.contributes?.commands;
    if (!Array.isArray(rawCommands)) {
      continue;
    }

    const source =
      readManifestLabel(pkg?.displayName) || readManifestLabel(pkg?.name) || ext.id;

    for (const rawCmd of rawCommands) {
      if (!rawCmd || typeof rawCmd !== "object") {
        continue;
      }
      const cmd = rawCmd as { command?: unknown; title?: unknown; category?: unknown };
      if (typeof cmd.command !== "string" || cmd.command.trim().length === 0) {
        continue;
      }
      const title = readManifestLabel(cmd.title);
      const category = readManifestLabel(cmd.category);
      const fullTitle =
        category && title ? `${category}: ${title}` : title || undefined;

      entries.push({
        id: cmd.command.trim(),
        title: fullTitle,
        source: source || undefined,
      });
    }
  }

  return entries;
}

/**
 * Reads current Click to Code settings from VS Code configuration.
 *
 * @returns Normalized host, port, token, project roots, highlight duration, and AI chat settings.
 */
function readSettings(): ExtensionSettings {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    host: config.get<string>("host", DEFAULT_HOST),
    port: config.get<number>("port", DEFAULT_PORT),
    token: config.get<string>("token", ""),
    roots: normalizeProjectRoots(config.get<unknown>("roots", [])),
    highlightDurationMs: config.get<number>(
      "highlightDurationMs",
      DEFAULT_HIGHLIGHT_DURATION_MS,
    ),
    autoAddToChat: config.get<boolean>("autoAddToChat", false),
    aiChatCommand: config.get<string>("aiChatCommand", ""),
    autoSendCommentsToChat: config.get<boolean>("autoSendCommentsToChat", false),
    autoDiscoverProjects: config.get<boolean>("autoDiscoverProjects", true),
  };
}

/**
 * Persists the configured project roots array to workspace settings when a
 * workspace is open, or global settings otherwise.
 *
 * @param roots - Updated ProjectRoot list.
 */
async function saveRoots(roots: ProjectRoot[]): Promise<void> {
  const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const hasWorkspace = (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
  const target = hasWorkspace
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
  await config.update("roots", roots, target);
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
function getWorkspaceFolders(): string[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.map((folder) => folder.uri.fsPath);
}

/**
 * Formats a newly chosen directory as a workspace-relative `./...` path when it
 * sits inside the primary workspace folder, keeping settings portable.
 *
 * @param selectedPath - Absolute directory chosen by the user.
 * @param workspaceBase - Primary workspace folder path, if any.
 * @returns Portable relative path or absolute path.
 */
function toStoredRootPath(selectedPath: string, workspaceBase: string | undefined): string {
  if (!workspaceBase) {
    return selectedPath;
  }
  const rel = relative(workspaceBase, selectedPath);
  if (rel === "") {
    return ".";
  }
  if (!rel.startsWith("..") && !isAbsolute(rel)) {
    const posixRel = rel.replace(/\\/g, "/");
    return `./${posixRel}`;
  }
  return selectedPath;
}

/**
 * Activates the Click to Code VS Code extension, starting the WebSocket server
 * and registering the activity bar panel, status bar, and multi-root router.
 *
 * @param context - VS Code extension lifecycle context.
 */
export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const highlighter = new CodeHighlighter();
  const statusBar = new ServerStatusBar(RESTART_COMMAND);
  let suppressConfigRestart = false;
  let savedCommentsText = context.workspaceState.get<string>(COMMENTS_STATE_KEY, "");
  let commentsRevision = 0;
  const stateListeners: Array<() => void> = [];

  await ensureAuthToken();

  /**
   * Writes the formatted comments to a real markdown file under extension storage,
   * selects its full content in an editor, and executes the configured AI chat command.
   */
  const sendCommentsToAiChat = async (text: string): Promise<void> => {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      void vscode.window.showInformationMessage("Click to Code: no saved comments to send.");
      return;
    }

    const settings = readSettings();
    const chatCommand = settings.aiChatCommand.trim();
    if (chatCommand.length === 0) {
      void vscode.window.showWarningMessage(
        "Click to Code: configure an AI Chat command in the sidebar before sending comments.",
      );
      return;
    }

    try {
      mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
      const commentsFile = join(context.globalStorageUri.fsPath, COMMENTS_FILE_NAME);
      writeFileSync(commentsFile, `${trimmed}\n`, "utf8");

      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(commentsFile));
      const editor = await vscode.window.showTextDocument(document, {
        preview: true,
        preserveFocus: false,
      });

      const lastLine = Math.max(0, document.lineCount - 1);
      const lastChar = document.lineAt(lastLine).text.length;
      const fullRange = new vscode.Range(0, 0, lastLine, lastChar);
      editor.selection = new vscode.Selection(fullRange.start, fullRange.end);
      editor.revealRange(fullRange);

      await vscode.commands.executeCommand(chatCommand);
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      void vscode.window.showWarningMessage(
        `Click to Code: failed to send comments using "${chatCommand}": ${reason}`,
      );
    }
  };

  const server = new RevealServer({
    onStateChange: (snapshot) => {
      statusBar.update(snapshot);
      for (const listener of stateListeners) {
        listener();
      }
    },
    onSearchElement: async (message: SearchElementMessage): Promise<RevealHandlerResult> => {
      const settings = readSettings();
      const effectiveRoots = buildEffectiveRoots(settings.roots, getWorkspaceFolders());
      const search = findElementInRoots(message.element, message.origin, effectiveRoots);

      if (!search.ok) {
        void vscode.window.showWarningMessage(`Click to Code: ${search.message}`);
        return { ok: false, code: search.code, message: search.message };
      }

      const syntheticReveal: RevealMessage = {
        type: MessageType.Reveal,
        file: search.filePath,
        line: search.location.line,
        column: search.location.column,
        endLine: search.location.endLine,
        endColumn: search.location.endColumn,
        origin: message.origin,
      };

      await highlighter.revealAndHighlight(
        search.filePath,
        syntheticReveal,
        settings.highlightDurationMs,
      );

      const chatCommand = settings.aiChatCommand.trim();
      if (settings.autoAddToChat && chatCommand.length > 0) {
        try {
          await vscode.commands.executeCommand(chatCommand);
        } catch (err: unknown) {
          const reason = err instanceof Error ? err.message : String(err);
          void vscode.window.showWarningMessage(
            `Click to Code: failed to run AI chat command "${chatCommand}": ${reason}`,
          );
        }
      }

      return { ok: true, file: search.filePath };
    },
    onSaveComments: async (message: SaveCommentsMessage): Promise<RevealHandlerResult> => {
      const settings = readSettings();
      const workspaceFolders = getWorkspaceFolders();
      const effectiveRoots = buildEffectiveRoots(settings.roots, workspaceFolders);
      const formatted = formatSavedComments(message, effectiveRoots, workspaceFolders[0]);

      savedCommentsText = formatted;
      commentsRevision += 1;
      await context.workspaceState.update(COMMENTS_STATE_KEY, savedCommentsText);

      for (const listener of stateListeners) {
        listener();
      }

      if (settings.autoSendCommentsToChat) {
        await sendCommentsToAiChat(formatted);
      }

      return { ok: true, file: `${message.comments.length} comments` };
    },
    onReveal: async (message: RevealMessage): Promise<RevealHandlerResult> => {
      const settings = readSettings();
      const effectiveRoots = buildEffectiveRoots(settings.roots, getWorkspaceFolders());
      const route = routeRevealRequest(message.file, message.origin, effectiveRoots);

      if (route.outcome === RouteOutcome.Error) {
        void vscode.window.showWarningMessage(`Click to Code: ${route.message}`);
        return { ok: false, code: route.code, message: route.message };
      }

      let targetFilePath: string;
      if (route.outcome === RouteOutcome.Resolved) {
        targetFilePath = route.filePath;
      } else {
        const hostPort = message.origin ? extractOriginHostPort(message.origin) : "";
        const originHint = hostPort ? ` (from ${hostPort})` : "";
        const picked = await vscode.window.showQuickPick(
          route.candidates.map((candidate) => ({
            label: candidate.root.name,
            description: candidate.root.path,
            detail:
              hostPort && !candidate.root.originPattern
                ? `${candidate.filePath} — will remember ${hostPort} for this root`
                : candidate.filePath,
            filePath: candidate.filePath,
            rootId: candidate.root.id,
            rootName: candidate.root.name,
            hasOriginPattern: Boolean(candidate.root.originPattern),
          })),
          {
            placeHolder: `Multiple project roots contain "${message.file}"${originHint}. Choose one to open:`,
          },
        );
        if (!picked) {
          return {
            ok: false,
            code: ErrorCode.AmbiguousRoot,
            message: `Ambiguous file across ${route.candidates.length} roots; selection cancelled`,
          };
        }
        targetFilePath = picked.filePath;

        // Auto-bind the webpage's host:port to the chosen root when it had no origin pattern yet.
        if (hostPort && !picked.hasOriginPattern && settings.roots.length > 0) {
          const updatedRoots = settings.roots.map((root) =>
            root.id === picked.rootId ? { ...root, originPattern: hostPort } : root,
          );
          await saveRoots(updatedRoots);
          void vscode.window.showInformationMessage(
            `Click to Code: linked ${hostPort} to "${picked.rootName}".`,
          );
        }
      }

      await highlighter.revealAndHighlight(
        targetFilePath,
        message,
        settings.highlightDurationMs,
      );

      const chatCommand = settings.aiChatCommand.trim();
      if (settings.autoAddToChat && chatCommand.length > 0) {
        try {
          await vscode.commands.executeCommand(chatCommand);
        } catch (err: unknown) {
          const reason = err instanceof Error ? err.message : String(err);
          void vscode.window.showWarningMessage(
            `Click to Code: failed to run AI chat command "${chatCommand}": ${reason}`,
          );
        }
      }

      return { ok: true, file: targetFilePath };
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

  /**
   * Scans open workspace folders for frontend package.json projects and adds
   * any newly discovered ones to Project Roots with `enabled: true`.
   *
   * @param silent - When true (e.g. startup scan), suppress info notifications.
   */
  const runDiscoverFrontendProjects = async (silent: boolean): Promise<void> => {
    const folders = getWorkspaceFolders();
    if (folders.length === 0) {
      if (!silent) {
        void vscode.window.showWarningMessage(
          "Click to Code: open a workspace folder to auto-discover frontend projects.",
        );
      }
      return;
    }

    const discovered = discoverFrontendProjects(folders);
    if (discovered.length === 0) {
      if (!silent) {
        void vscode.window.showInformationMessage(
          "Click to Code: no frontend projects found in workspace.",
        );
      }
      return;
    }

    const current = readSettings().roots;
    const existingAbsPaths = new Set<string>();
    for (const root of current) {
      const abs = resolveRootAbsolutePath(root.path, folders[0]);
      if (abs !== null) {
        existingAbsPaths.add(resolve(abs));
      }
    }

    const added: ProjectRoot[] = [];
    for (const project of discovered) {
      const normalizedAbs = resolve(project.absolutePath);
      if (existingAbsPaths.has(normalizedAbs)) {
        continue;
      }
      existingAbsPaths.add(normalizedAbs);
      added.push({
        id: randomUUID(),
        name: project.name,
        path: toStoredRootPath(normalizedAbs, folders[0]),
        originPattern: project.originPattern,
        enabled: true,
      });
    }

    if (added.length > 0) {
      await saveRoots([...current, ...added]);
      for (const listener of stateListeners) {
        listener();
      }
    }

    if (!silent) {
      if (added.length > 0) {
        const names = added.map((item) => item.name).join(", ");
        void vscode.window.showInformationMessage(
          `Click to Code: added ${added.length} frontend project${added.length === 1 ? "" : "s"} (${names}).`,
        );
      } else {
        void vscode.window.showInformationMessage(
          `Click to Code: all ${discovered.length} discovered frontend project${discovered.length === 1 ? "" : "s"} are already in Project Roots.`,
        );
      }
    }
  };

  const panelProvider = new ControlPanelViewProvider({
    getState: () => {
      const settings = readSettings();
      return {
        host: settings.host,
        port: settings.port,
        token: settings.token,
        highlightDurationMs: settings.highlightDurationMs,
        autoAddToChat: settings.autoAddToChat,
        aiChatCommand: settings.aiChatCommand,
        autoSendCommentsToChat: settings.autoSendCommentsToChat,
        commentsText: savedCommentsText,
        commentsRevision,
        autoDiscoverProjects: settings.autoDiscoverProjects,
        roots: settings.roots,
        snapshot: server.getSnapshot(),
      };
    },
    onApplyServer: async (host, port, token, highlightDurationMs) => {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      suppressConfigRestart = true;
      try {
        await config.update("host", host, vscode.ConfigurationTarget.Global);
        await config.update("port", port, vscode.ConfigurationTarget.Global);
        await config.update("token", token, vscode.ConfigurationTarget.Global);
        await config.update(
          "highlightDurationMs",
          highlightDurationMs,
          vscode.ConfigurationTarget.Global,
        );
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
    onUpdateAiChat: async (autoAddToChat: boolean, aiChatCommand: string) => {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      await config.update("autoAddToChat", autoAddToChat, vscode.ConfigurationTarget.Global);
      await config.update("aiChatCommand", aiChatCommand, vscode.ConfigurationTarget.Global);
    },
    onSearchCommands: async (query: string): Promise<CommandSuggestion[]> => {
      const registeredIds = await vscode.commands.getCommands(true);
      const catalog = buildCommandCatalog(registeredIds, collectContributedCommands());
      return searchCommandCatalog(catalog, query);
    },
    onUpdateCommentsText: async (text: string) => {
      savedCommentsText = text;
      await context.workspaceState.update(COMMENTS_STATE_KEY, savedCommentsText);
    },
    onUpdateAutoSendComments: async (enabled: boolean) => {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      await config.update("autoSendCommentsToChat", enabled, vscode.ConfigurationTarget.Global);
    },
    onSendCommentsToChat: async (text: string) => {
      await sendCommentsToAiChat(text);
    },
    onClearComments: async () => {
      savedCommentsText = "";
      commentsRevision += 1;
      await context.workspaceState.update(COMMENTS_STATE_KEY, "");
    },
    onAddRoot: async () => {
      const folders = getWorkspaceFolders();
      const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri: folders[0] ? vscode.Uri.file(folders[0]) : undefined,
        openLabel: "Add Project Root",
      });
      if (!picked || picked.length === 0) {
        return;
      }

      const selectedFsPath = picked[0].fsPath;
      const storedPath = toStoredRootPath(selectedFsPath, folders[0]);
      const detectedOrigin = detectOriginPatternForDir(selectedFsPath);
      const originInput = await vscode.window.showInputBox({
        prompt: "Optional origin pattern for this root (e.g. localhost:3000)",
        value: detectedOrigin ?? "",
        placeHolder: "Leave empty to match by path",
      });

      const current = readSettings().roots;
      const nextRoot: ProjectRoot = {
        id: randomUUID(),
        name: basename(selectedFsPath) || storedPath,
        path: storedPath,
        originPattern: originInput?.trim() ? originInput.trim() : undefined,
        enabled: true,
      };
      await saveRoots([...current, nextRoot]);
    },
    onRemoveRoot: async (id: string) => {
      const current = readSettings().roots;
      await saveRoots(current.filter((root) => root.id !== id));
    },
    onUpdateRoot: async (id: string, name: string, path: string, originPattern: string) => {
      const current = readSettings().roots;
      const updated = current.map((root) => {
        if (root.id !== id) {
          return root;
        }
        const trimmedName = name.trim();
        const trimmedPath = path.trim();
        const trimmedOrigin = originPattern.trim();
        return {
          ...root,
          name: trimmedName.length > 0 ? trimmedName : root.name,
          path: trimmedPath.length > 0 ? trimmedPath : root.path,
          originPattern: trimmedOrigin.length > 0 ? trimmedOrigin : undefined,
        };
      });
      await saveRoots(updated);
    },
    onToggleRoot: async (id: string, enabled: boolean) => {
      const current = readSettings().roots;
      const updated = current.map((root) => (root.id === id ? { ...root, enabled } : root));
      await saveRoots(updated);
    },
    onDiscoverProjects: async () => {
      await runDiscoverFrontendProjects(false);
    },
    onUpdateAutoDiscover: async (enabled: boolean) => {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      await config.update("autoDiscoverProjects", enabled, vscode.ConfigurationTarget.Global);
      if (enabled) {
        await runDiscoverFrontendProjects(true);
      }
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

  const addProjectRootDisposable = vscode.commands.registerCommand(
    ADD_PROJECT_ROOT_COMMAND,
    async (resourceUri?: vscode.Uri) => {
      const folders = getWorkspaceFolders();
      let targetDir: string | undefined;

      if (resourceUri && resourceUri.scheme === "file") {
        const fsPath = resourceUri.fsPath;
        try {
          targetDir = statSync(fsPath).isDirectory() ? fsPath : dirname(fsPath);
        } catch {
          targetDir = fsPath;
        }
      } else if (folders.length === 1) {
        // Right-clicking empty space in Explorer adds the current workspace folder.
        targetDir = folders[0];
      } else if (folders.length > 1) {
        const chosen = await vscode.window.showWorkspaceFolderPick({
          placeHolder: "Select workspace folder to add as a Click to Code Project Root",
        });
        targetDir = chosen?.uri.fsPath;
      }

      if (!targetDir) {
        void vscode.window.showWarningMessage(
          "Click to Code: no project directory selected or open in workspace.",
        );
        return;
      }

      const resolvedTarget = resolve(targetDir);
      const storedPath = toStoredRootPath(resolvedTarget, folders[0]);
      const detectedOrigin = detectOriginPatternForDir(resolvedTarget);
      const current = readSettings().roots;

      const existing = current.find((root) => {
        const rootAbs = resolveRootAbsolutePath(root.path, folders[0]);
        return rootAbs !== null && resolve(rootAbs) === resolvedTarget;
      });

      if (existing) {
        const needsUpdate = !existing.enabled || (!existing.originPattern && detectedOrigin);
        if (needsUpdate) {
          const updated = current.map((root) =>
            root.id === existing.id
              ? {
                  ...root,
                  enabled: true,
                  originPattern: root.originPattern ?? detectedOrigin,
                }
              : root,
          );
          await saveRoots(updated);
          panelProvider.postState();
          const suffix = !existing.originPattern && detectedOrigin ? ` (${detectedOrigin})` : "";
          void vscode.window.showInformationMessage(
            `Click to Code: updated existing Project Root "${existing.name}"${suffix}.`,
          );
        } else {
          void vscode.window.showInformationMessage(
            `Click to Code: "${existing.name}" is already in Project Roots.`,
          );
        }
        return;
      }

      const name = basename(resolvedTarget) || storedPath;
      const nextRoot: ProjectRoot = {
        id: randomUUID(),
        name,
        path: storedPath,
        originPattern: detectedOrigin,
        enabled: true,
      };
      await saveRoots([...current, nextRoot]);
      panelProvider.postState();

      const originNote = detectedOrigin ? ` with origin ${detectedOrigin}` : "";
      void vscode.window.showInformationMessage(
        `Click to Code: added "${name}" (${storedPath}) to Project Roots${originNote}.`,
      );
    },
  );

  const discoverProjectsDisposable = vscode.commands.registerCommand(
    DISCOVER_PROJECTS_COMMAND,
    async () => {
      await runDiscoverFrontendProjects(false);
    },
  );

  const configChangeDisposable = vscode.workspace.onDidChangeConfiguration((event) => {
    if (
      event.affectsConfiguration(`${CONFIG_SECTION}.roots`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.autoAddToChat`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.aiChatCommand`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.autoSendCommentsToChat`) ||
      event.affectsConfiguration(`${CONFIG_SECTION}.autoDiscoverProjects`)
    ) {
      panelProvider.postState();
    }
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
    addProjectRootDisposable,
    discoverProjectsDisposable,
    configChangeDisposable,
    {
      dispose: () => {
        void server.stop();
      },
    },
  );

  statusBar.update(server.getSnapshot());
  if (readSettings().autoDiscoverProjects) {
    await runDiscoverFrontendProjects(true);
  }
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
