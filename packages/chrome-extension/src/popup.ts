import { ConnectionState } from "./connection-state.js";
import { ExtensionMessageType } from "./extension-message-type.js";
import {
  parseEnabledHosts,
  type ChromeExtensionSettings,
} from "./extension-settings.js";
import type { WsClientSnapshot } from "./ws-client.js";

const statusDot = document.getElementById("statusDot") as HTMLSpanElement;
const statusText = document.getElementById("statusText") as HTMLSpanElement;
const errorBox = document.getElementById("errorBox") as HTMLDivElement;
const hostInput = document.getElementById("hostInput") as HTMLInputElement;
const portInput = document.getElementById("portInput") as HTMLInputElement;
const tokenInput = document.getElementById("tokenInput") as HTMLInputElement;
const hostsInput = document.getElementById("hostsInput") as HTMLInputElement;
const togglePickerBtn = document.getElementById("togglePickerBtn") as HTMLButtonElement;
const commentModeBtn = document.getElementById("commentModeBtn") as HTMLButtonElement;
const saveBtn = document.getElementById("saveBtn") as HTMLButtonElement;

function renderStatus(snapshot: WsClientSnapshot, extraError?: string): void {
  statusDot.className = `dot ${snapshot.state}`;
  const labels: Record<ConnectionState, string> = {
    [ConnectionState.Connected]: "Connected",
    [ConnectionState.Connecting]: "Connecting...",
    [ConnectionState.Disconnected]: "Disconnected",
    [ConnectionState.Error]: "Error",
  };
  statusText.textContent = labels[snapshot.state];

  const errorMessage = extraError ?? snapshot.lastError ?? "";
  errorBox.textContent = errorMessage;
  errorBox.classList.toggle("visible", errorMessage.length > 0);
}

function renderSettings(settings: ChromeExtensionSettings): void {
  hostInput.value = settings.host;
  portInput.value = String(settings.port);
  tokenInput.value = settings.token;
  hostsInput.value = settings.enabledHosts.join(", ");
}

chrome.runtime.sendMessage(
  { type: ExtensionMessageType.GetState },
  (response: { settings: ChromeExtensionSettings; snapshot: WsClientSnapshot } | undefined) => {
    if (!response) {
      return;
    }
    renderSettings(response.settings);
    renderStatus(response.snapshot);
  },
);

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === ExtensionMessageType.StateChanged && message.snapshot) {
    renderStatus(message.snapshot as WsClientSnapshot);
  }
});

togglePickerBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage(
    { type: ExtensionMessageType.TogglePicker },
    (response: { ok: boolean; error?: string } | undefined) => {
      if (response?.ok) {
        window.close();
      } else if (response?.error) {
        errorBox.textContent = response.error;
        errorBox.classList.add("visible");
      }
    },
  );
});

commentModeBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage(
    { type: ExtensionMessageType.OpenCommentMode },
    (response: { ok: boolean; error?: string } | undefined) => {
      if (response?.ok) {
        window.close();
      } else if (response?.error) {
        errorBox.textContent = response.error;
        errorBox.classList.add("visible");
      }
    },
  );
});

saveBtn.addEventListener("click", () => {
  const settings: ChromeExtensionSettings = {
    host: hostInput.value.trim() || "127.0.0.1",
    port: Number(portInput.value) || 9123,
    token: tokenInput.value.trim(),
    enabledHosts: parseEnabledHosts(hostsInput.value),
  };

  chrome.runtime.sendMessage(
    { type: ExtensionMessageType.UpdateSettings, settings },
    (response: { settings: ChromeExtensionSettings; snapshot: WsClientSnapshot } | undefined) => {
      if (response) {
        renderSettings(response.settings);
        renderStatus(response.snapshot);
      }
    },
  );
});
