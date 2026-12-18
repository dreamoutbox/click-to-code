import type { SourceLocation } from "@click-to-code/protocol";
import { BridgeEvent, PROBE_ATTRIBUTE } from "./bridge-event.js";
import { ExtensionMessageType } from "./extension-message-type.js";
import { PickerOverlay, ToastTone } from "./picker-overlay.js";
import { DataAttributeResolver } from "./resolvers/data-attribute-resolver.js";

const TOGGLE_DEBOUNCE_MS = 250;

let pickerActive = false;
let probeCounter = 0;
let lastToggleTimestamp = 0;
const overlay = new PickerOverlay();
const fallbackDataAttrResolver = new DataAttributeResolver();

/**
 * Formats a resolved location concisely for the hover label and toast
 * (e.g. `src/CounterCard.tsx:7-20` or `src/App.tsx:6`).
 *
 * @param location - Resolved SourceLocation.
 * @returns Human-readable file and line range string.
 */
function formatLocationBadge(location: SourceLocation): string {
  if (location.endLine !== undefined && location.endLine > location.line) {
    return `${location.file}:${location.line}-${location.endLine}`;
  }
  return `${location.file}:${location.line}`;
}

/**
 * Resolves the source location of a DOM element by querying the MAIN-world
 * page bridge synchronously, falling back to direct `data-source` inspection
 * if the MAIN-world script is unavailable.
 *
 * @param element - Hovered or clicked DOM element.
 * @returns Resolved SourceLocation or null.
 */
function resolveElementLocation(element: Element): SourceLocation | null {
  probeCounter += 1;
  const requestId = `req-${probeCounter}`;
  const probeId = `probe-${probeCounter}`;
  let resolved: SourceLocation | null = null;
  let receivedResponse = false;

  const onResponse = (event: Event): void => {
    const detail = (event as CustomEvent<{ requestId?: string; location?: SourceLocation | null }>)
      .detail;
    if (detail?.requestId === requestId) {
      receivedResponse = true;
      resolved = detail.location ?? null;
    }
  };

  element.setAttribute(PROBE_ATTRIBUTE, probeId);
  window.addEventListener(BridgeEvent.ResolveResponse, onResponse);
  try {
    window.dispatchEvent(
      new CustomEvent(BridgeEvent.ResolveRequest, {
        detail: { requestId, probeId },
      }),
    );
  } finally {
    window.removeEventListener(BridgeEvent.ResolveResponse, onResponse);
    element.removeAttribute(PROBE_ATTRIBUTE);
  }

  if (receivedResponse) {
    return resolved;
  }
  return fallbackDataAttrResolver.resolve(element);
}

/**
 * Builds a compact overlay caption for the hovered element.
 *
 * @param element - Hovered DOM element.
 * @returns Tag name plus resolved source file:line[-endLine] when available.
 */
function formatHoverLabel(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const location = resolveElementLocation(element);
  if (!location) {
    return `<${tag}> (no source info)`;
  }
  return `<${tag}> ${formatLocationBadge(location)}`;
}

function isOwnOverlayElement(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.clickToCodeUi === "true";
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function handleMouseMove(event: MouseEvent): void {
  if (!pickerActive) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element) || isOwnOverlayElement(target)) {
    return;
  }
  overlay.highlight(target, formatHoverLabel(target));
}

function handleGlobalKeyDown(event: KeyboardEvent): void {
  if (pickerActive && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    setPickerActive(false);
    overlay.showToast("Click to Code picker cancelled", ToastTone.Info);
    return;
  }

  // Fallback Alt+Shift+C listener directly in the page so the shortcut works
  // even when Chrome does not bind suggested_key automatically.
  const isToggleShortcut =
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    event.code === "KeyC";

  if (!isToggleShortcut) {
    return;
  }
  if (!pickerActive && isEditableElement(event.target)) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  if (pickerActive) {
    setPickerActive(false);
    overlay.showToast("Click to Code picker cancelled", ToastTone.Info);
    return;
  }

  chrome.runtime.sendMessage(
    { type: ExtensionMessageType.TogglePicker },
    (response: { ok?: boolean; error?: string } | undefined) => {
      if (chrome.runtime.lastError) {
        overlay.showToast(
          `Click to Code: ${chrome.runtime.lastError.message}`,
          ToastTone.Error,
        );
        return;
      }
      if (response && !response.ok && response.error) {
        overlay.showToast(`Click to Code: ${response.error}`, ToastTone.Error);
      }
    },
  );
}

function handleClick(event: MouseEvent): void {
  if (!pickerActive) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element) || isOwnOverlayElement(target)) {
    return;
  }

  // Prevent normal links or buttons from triggering while picking.
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();

  const location = resolveElementLocation(target);
  setPickerActive(false);

  if (!location) {
    const tag = target.tagName.toLowerCase();
    overlay.showToast(
      `Click to Code: no source info on <${tag}>. Ensure dev mode is active or add vite-plugin-source-attr.`,
      ToastTone.Error,
    );
    return;
  }

  chrome.runtime.sendMessage(
    {
      type: ExtensionMessageType.ElementPicked,
      location,
      origin: window.location.origin,
    },
    (response: { ok?: boolean; file?: string; message?: string } | undefined) => {
      if (chrome.runtime.lastError) {
        overlay.showToast(
          `Click to Code error: ${chrome.runtime.lastError.message}`,
          ToastTone.Error,
        );
        return;
      }
      if (response?.ok) {
        overlay.showToast(
          `Opened ${formatLocationBadge(location)} in VS Code`,
          ToastTone.Success,
        );
      } else {
        overlay.showToast(
          `Click to Code: ${response?.message ?? "Failed to reveal in VS Code"}`,
          ToastTone.Error,
        );
      }
    },
  );
}

/**
 * Enables or disables element picker listeners on the current page.
 *
 * @param active - True to start picking, false to restore normal interaction.
 */
function setPickerActive(active: boolean): void {
  if (pickerActive === active) {
    return;
  }
  pickerActive = active;
  lastToggleTimestamp = Date.now();

  if (active) {
    document.documentElement.style.cursor = "crosshair";
    window.addEventListener("mousemove", handleMouseMove, true);
    window.addEventListener("click", handleClick, true);
    overlay.showToast("Click an element to open in VS Code (Esc to cancel)", ToastTone.Info);
  } else {
    document.documentElement.style.cursor = "";
    window.removeEventListener("mousemove", handleMouseMove, true);
    window.removeEventListener("click", handleClick, true);
    overlay.hideHighlight();
  }
}

// Always listen for Escape and Alt+Shift+C on the page.
window.addEventListener("keydown", handleGlobalKeyDown, true);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return;
  }
  if (message.type === ExtensionMessageType.TogglePicker) {
    // Guard against double-toggle if both chrome.commands and page keydown fire together.
    if (Date.now() - lastToggleTimestamp < TOGGLE_DEBOUNCE_MS) {
      sendResponse({ active: pickerActive });
      return;
    }
    setPickerActive(!pickerActive);
    sendResponse({ active: pickerActive });
    return;
  }
  if (message.type === ExtensionMessageType.SetPickerActive) {
    setPickerActive(Boolean(message.active));
    sendResponse({ active: pickerActive });
    return;
  }
  if (message.type === ExtensionMessageType.ShowToast && typeof message.message === "string") {
    overlay.showToast(
      `Click to Code: ${message.message}`,
      message.isError ? ToastTone.Error : ToastTone.Info,
    );
    sendResponse({ ok: true });
  }
});
