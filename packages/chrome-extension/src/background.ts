import { ErrorCode, MessageType, type SourceLocation } from "@click-to-code/protocol";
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

async function togglePickerInActiveTab(): Promise<{ ok: boolean; active?: boolean; error?: string }> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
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
    return { ok: false, error: "Picker only works on http:// or https:// pages" };
  }

  const settings = await loadSettings();
  if (!isHostAllowed(parsedUrl.hostname, settings.enabledHosts)) {
    return {
      ok: false,
      error: `Host "${parsedUrl.hostname}" is not in enabled hosts. Add it below and save.`,
    };
  }

  const snapshot = wsClient.getSnapshot();
  if (snapshot.state !== ConnectionState.Connected) {
    wsClient.keepAlive();
    return {
      ok: false,
      error: `Not connected to VS Code (${settings.host}:${settings.port}). Check VS Code panel & token.`,
    };
  }

  try {
    const response = (await chrome.tabs.sendMessage(tab.id, {
      type: ExtensionMessageType.TogglePicker,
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
    void togglePickerInActiveTab();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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
      void togglePickerInActiveTab().then((result) => {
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

      void wsClient
        .sendReveal({
          type: MessageType.Reveal,
          file: location.file,
          line: location.line,
          column: location.column,
          endLine: location.endLine,
          endColumn: location.endColumn,
          origin,
        })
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
