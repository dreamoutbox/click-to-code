import {
  ErrorCode,
  MessageType,
  type CommentEntry,
  type ElementFingerprint,
  type SourceLocation,
} from "@click-to-code/protocol";
import { ConnectionState } from "./connection-state.js";
import { ExtensionMessageType } from "./extension-message-type.js";
import {
  buildWebSocketUrl,
  DEFAULT_SETTINGS,
  isHostAllowed,
  type ChromeExtensionSettings,
} from "./extension-settings.js";
import { VsCodeWsClient, type WsClientSnapshot } from "./ws-client.js";

const STORAGE_KEY = "clickToCodeSettings";
const KEEPALIVE_ALARM = "clickToCodeKeepAlive";
const TOGGLE_PICKER_COMMAND = "toggle-picker";
const CONNECT_WAIT_TIMEOUT_MS = 1500;

let currentSettings: ChromeExtensionSettings = { ...DEFAULT_SETTINGS };

/**
 * Updates the Chrome extension toolbar badge to reflect connection state.
 *
 * @param snapshot - Latest WebSocket client snapshot.
 */
function updateActionBadge(snapshot: WsClientSnapshot): void {
  switch (snapshot.state) {
    case ConnectionState.Connected:
      void chrome.action.setBadgeText({ text: "ON" });
      void chrome.action.setBadgeBackgroundColor({ color: "#16a34a" });
      break;
    case ConnectionState.Connecting:
      void chrome.action.setBadgeText({ text: "..." });
      void chrome.action.setBadgeBackgroundColor({ color: "#ca8a04" });
      break;
    case ConnectionState.Error:
      void chrome.action.setBadgeText({ text: "ERR" });
      void chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
      break;
    case ConnectionState.Disconnected:
      void chrome.action.setBadgeText({ text: "OFF" });
      void chrome.action.setBadgeBackgroundColor({ color: "#6b7280" });
      break;
  }
}

const wsClient = new VsCodeWsClient({
  onStateChange: (snapshot) => {
    updateActionBadge(snapshot);
    void chrome.runtime
      .sendMessage({
        type: ExtensionMessageType.StateChanged,
        snapshot,
      })
      .catch(() => {
        // Popup is closed; ignore missing receiver error.
      });
  },
});

async function loadSettings(): Promise<ChromeExtensionSettings> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const raw = stored[STORAGE_KEY] as Partial<ChromeExtensionSettings> | undefined;
  currentSettings = {
    host: typeof raw?.host === "string" && raw.host.trim() ? raw.host.trim() : DEFAULT_SETTINGS.host,
    port:
      typeof raw?.port === "number" && Number.isInteger(raw.port)
        ? raw.port
        : DEFAULT_SETTINGS.port,
    token: typeof raw?.token === "string" ? raw.token.trim() : DEFAULT_SETTINGS.token,
    enabledHosts: Array.isArray(raw?.enabledHosts)
      ? raw.enabledHosts
      : DEFAULT_SETTINGS.enabledHosts,
  };
  return currentSettings;
}

async function saveSettings(next: ChromeExtensionSettings): Promise<void> {
  currentSettings = next;
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  wsClient.connect(buildWebSocketUrl(next));
}

async function ensureConnected(): Promise<void> {
  const settings = await loadSettings();
  const targetUrl = buildWebSocketUrl(settings);
  const snapshot = wsClient.getSnapshot();
  if (
    snapshot.state === ConnectionState.Disconnected ||
    snapshot.state === ConnectionState.Error ||
    snapshot.url !== targetUrl
  ) {
    wsClient.connect(targetUrl);
  }
}

async function ensureConnectedAndWait(): Promise<boolean> {
  await ensureConnected();
  return wsClient.waitUntilConnected(CONNECT_WAIT_TIMEOUT_MS);
}

async function notifyTabError(tabId: number, error: string): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: ExtensionMessageType.ShowToast,
      message: error,
      isError: true,
    });
  } catch {
    // Content script is not present on this tab; ignore.
  }
}

async function dispatchToolToActiveTab(
  messageType: ExtensionMessageType.TogglePicker | ExtensionMessageType.OpenCommentMode,
  senderTab?: chrome.tabs.Tab,
  showErrorInTab = false,
): Promise<{ ok: boolean; active?: boolean; error?: string }> {
  const tab =
    senderTab && senderTab.id !== undefined
      ? senderTab
      : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

  if (!tab || tab.id === undefined || !tab.url) {
    return { ok: false, error: "No active web tab found" };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(tab.url);
  } catch {
    return { ok: false, error: "Active tab URL is not supported" };
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    return { ok: false, error: "Click to Code only works on http:// or https:// pages" };
  }

  const settings = await loadSettings();
  if (!isHostAllowed(parsedUrl.hostname, settings.enabledHosts)) {
    const error = `Host "${parsedUrl.hostname}" is not in enabled hosts. Add it in the extension popup.`;
    if (showErrorInTab) {
      await notifyTabError(tab.id, error);
    }
    return { ok: false, error };
  }

  const connected = await ensureConnectedAndWait();
  if (!connected) {
    const error = `Not connected to VS Code (${settings.host}:${settings.port}). Check VS Code panel & token.`;
    if (showErrorInTab) {
      await notifyTabError(tab.id, error);
    }
    return { ok: false, error };
  }

  try {
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: messageType,
    })) as { active?: boolean } | undefined;
    return { ok: true, active: Boolean(response?.active) };
  } catch {
    return {
      ok: false,
      error: "Reload the page once after installing or updating the extension",
    };
  }
}

void chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    wsClient.keepAlive();
  }
});

chrome.runtime.onInstalled.addListener(() => {
  void ensureConnected();
});

chrome.runtime.onStartup.addListener(() => {
  void ensureConnected();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === TOGGLE_PICKER_COMMAND) {
    void dispatchToolToActiveTab(ExtensionMessageType.TogglePicker, undefined, true);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return false;
  }

  switch (message.type) {
    case ExtensionMessageType.GetState: {
      void loadSettings().then((settings) => {
        sendResponse({
          settings,
          snapshot: wsClient.getSnapshot(),
        });
      });
      return true;
    }
    case ExtensionMessageType.UpdateSettings: {
      const incoming = message.settings as Partial<ChromeExtensionSettings> | undefined;
      const next: ChromeExtensionSettings = {
        host: incoming?.host?.trim() || DEFAULT_SETTINGS.host,
        port: Number(incoming?.port) || DEFAULT_SETTINGS.port,
        token: incoming?.token?.trim() ?? "",
        enabledHosts: Array.isArray(incoming?.enabledHosts)
          ? incoming.enabledHosts
          : currentSettings.enabledHosts,
      };
      void saveSettings(next).then(() => {
        sendResponse({
          settings: next,
          snapshot: wsClient.getSnapshot(),
        });
      });
      return true;
    }
    case ExtensionMessageType.Reconnect: {
      void loadSettings().then((settings) => {
        wsClient.connect(buildWebSocketUrl(settings));
        sendResponse({ snapshot: wsClient.getSnapshot() });
      });
      return true;
    }
    case ExtensionMessageType.TogglePicker: {
      void dispatchToolToActiveTab(ExtensionMessageType.TogglePicker, sender.tab, false).then(
        (result) => {
          sendResponse(result);
        },
      );
      return true;
    }
    case ExtensionMessageType.OpenCommentMode: {
      void dispatchToolToActiveTab(ExtensionMessageType.OpenCommentMode, sender.tab, false).then(
        (result) => {
          sendResponse(result);
        },
      );
      return true;
    }
    case ExtensionMessageType.SearchElement: {
      const element = message.element as ElementFingerprint | undefined;
      const origin = typeof message.origin === "string" ? message.origin : undefined;
      if (!element || !element.tag) {
        sendResponse({
          ok: false,
          code: ErrorCode.InvalidMessage,
          message: "Missing element fingerprint for search",
        });
        return false;
      }

      void ensureConnectedAndWait()
        .then(() =>
          wsClient.sendSearchElement({
            type: MessageType.SearchElement,
            element,
            origin,
          }),
        )
        .then((result) => {
          sendResponse(result);
        });
      return true;
    }
    case ExtensionMessageType.SaveComments: {
      const comments = message.comments as CommentEntry[] | undefined;
      const origin = typeof message.origin === "string" ? message.origin : undefined;
      const pageUrl = typeof message.pageUrl === "string" ? message.pageUrl : undefined;
      if (!Array.isArray(comments) || comments.length === 0) {
        sendResponse({
          ok: false,
          code: ErrorCode.InvalidMessage,
          message: "No comments to save",
        });
        return false;
      }

      void ensureConnectedAndWait()
        .then(() =>
          wsClient.sendSaveComments({
            type: MessageType.SaveComments,
            comments,
            origin,
            pageUrl,
          }),
        )
        .then((result) => {
          sendResponse(result);
        });
      return true;
    }
    case ExtensionMessageType.ElementPicked: {
      const location = message.location as SourceLocation | undefined;
      const origin = typeof message.origin === "string" ? message.origin : undefined;
      if (!location || !location.file || !location.line) {
        sendResponse({
          ok: false,
          code: ErrorCode.InvalidMessage,
          message: "Missing source location in picked element",
        });
        return false;
      }

      void ensureConnectedAndWait()
        .then(() =>
          wsClient.sendReveal({
            type: MessageType.Reveal,
            file: location.file,
            line: location.line,
            column: location.column,
            endLine: location.endLine,
            endColumn: location.endColumn,
            origin,
          }),
        )
        .then((result) => {
          sendResponse(result);
        });
      return true;
    }
    default:
      return false;
  }
});

void ensureConnected();
