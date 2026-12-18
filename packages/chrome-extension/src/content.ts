import { parseSourceLocation, type SourceLocation } from "@click-to-code/protocol";
import { ExtensionMessageType } from "./extension-message-type.js";
import { PickerOverlay, ToastTone } from "./picker-overlay.js";

const SOURCE_ATTR_NAME = "data-source";

let pickerActive = false;
const overlay = new PickerOverlay();

/**
 * Walks up the DOM tree from `startElement` looking for a `data-source`
 * attribute formatted as `file:line` or `file:line:col`.
 *
 * @param startElement - Clicked or hovered DOM element.
 * @returns Parsed SourceLocation if found, otherwise null.
 */
function findDataSourceAttribute(startElement: Element | null): SourceLocation | null {
  let current: Element | null = startElement;
  while (current !== null) {
    const raw = current.getAttribute(SOURCE_ATTR_NAME);
    if (raw) {
      const parsed = parseSourceLocation(raw);
      if (parsed !== null) {
        return parsed;
      }
    }
    current = current.parentElement;
  }
  return null;
}

/**
 * Builds a compact overlay caption for the hovered element.
 *
 * @param element - Hovered DOM element.
 * @returns Tag name plus resolved source file:line when available.
 */
function formatHoverLabel(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const location = findDataSourceAttribute(element);
  if (!location) {
    return `<${tag}> (no source info)`;
  }
  return `<${tag}> ${location.file}:${location.line}`;
}

function isOwnOverlayElement(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.dataset.clickToCodeUi === "true";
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

function handleKeyDown(event: KeyboardEvent): void {
  if (pickerActive && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    setPickerActive(false);
    overlay.showToast("Click to Code picker cancelled", ToastTone.Info);
  }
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

  const location = findDataSourceAttribute(target);
  setPickerActive(false);

  if (!location) {
    overlay.showToast(
      "Click to Code: no source location found on this element",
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
          `Opened ${location.file}:${location.line} in VS Code`,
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

  if (active) {
    document.documentElement.style.cursor = "crosshair";
    window.addEventListener("mousemove", handleMouseMove, true);
    window.addEventListener("click", handleClick, true);
    window.addEventListener("keydown", handleKeyDown, true);
    overlay.showToast("Click an element to open in VS Code (Esc to cancel)", ToastTone.Info);
  } else {
    document.documentElement.style.cursor = "";
    window.removeEventListener("mousemove", handleMouseMove, true);
    window.removeEventListener("click", handleClick, true);
    window.removeEventListener("keydown", handleKeyDown, true);
    overlay.hideHighlight();
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") {
    return;
  }
  if (message.type === ExtensionMessageType.TogglePicker) {
    setPickerActive(!pickerActive);
    sendResponse({ active: pickerActive });
    return;
  }
  if (message.type === ExtensionMessageType.SetPickerActive) {
    setPickerActive(Boolean(message.active));
    sendResponse({ active: pickerActive });
  }
});
