import type { CommentEntry, ElementFingerprint, SourceLocation } from "@click-to-code/protocol";
import { ActiveTool } from "./active-tool.js";
import { BottomToolbar } from "./bottom-toolbar.js";
import { BridgeEvent, PROBE_ATTRIBUTE } from "./bridge-event.js";
import { CommentLayer } from "./comment-layer.js";
import { captureElementFingerprint } from "./element-fingerprint.js";
import { ExtensionMessageType } from "./extension-message-type.js";
import type { CommentRect, PageComment } from "./page-comment.js";
import { PickerOverlay, ToastTone } from "./picker-overlay.js";
import { DataAttributeResolver } from "./resolvers/data-attribute-resolver.js";
import type { ResolvedSource } from "./resolvers/source-resolver.js";
import {
  collectElementsInRect,
  deduplicateLocations,
  type ViewportRect,
} from "./selection-matcher.js";
import { mapLocationFromCache, mapLocationWithSourceMap } from "./source-map-resolver.js";

const TOGGLE_DEBOUNCE_MS = 250;
const MIN_DRAG_DISTANCE_PX = 4;

let activeTool: ActiveTool = ActiveTool.None;
let toolbarVisible = false;
let isSavingComments = false;
let probeCounter = 0;
let commentCounter = 0;
let lastToggleTimestamp = 0;
let comments: PageComment[] = [];

// Active drag state in Comment Mode.
let dragStartX = 0;
let dragStartY = 0;
let isDragging = false;
let suppressNextClick = false;

const overlay = new PickerOverlay();
const commentLayer = new CommentLayer();
const fallbackDataAttrResolver = new DataAttributeResolver();

const toolbar = new BottomToolbar({
  onSelectTool: (tool) => {
    setActiveTool(tool);
  },
  onSave: () => {
    saveAllCommentsToVsCode();
  },
  onClear: () => {
    comments = [];
    closeCommentComposer();
    renderCommentState();
    overlay.showToast("Cleared all comments on this page", ToastTone.Info);
  },
  onClose: () => {
    closeToolbarAndTools();
  },
});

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

function stripCompiledUrl(resolved: ResolvedSource): SourceLocation {
  const clean: SourceLocation = {
    file: resolved.file,
    line: resolved.line,
  };
  if (resolved.column !== undefined) {
    clean.column = resolved.column;
  }
  if (resolved.endLine !== undefined) {
    clean.endLine = resolved.endLine;
  }
  if (resolved.endColumn !== undefined) {
    clean.endColumn = resolved.endColumn;
  }
  return clean;
}

/**
 * Resolves the raw source location (plus optional compiledUrl for React 19 `_debugStack`)
 * by querying the MAIN-world page bridge synchronously.
 *
 * @param element - Hovered or clicked DOM element.
 * @returns ResolvedSource or null.
 */
function resolveElementRaw(element: Element): ResolvedSource | null {
  probeCounter += 1;
  const requestId = `req-${probeCounter}`;
  const probeId = `probe-${probeCounter}`;
  let resolved: ResolvedSource | null = null;
  let receivedResponse = false;

  const onResponse = (event: Event): void => {
    const detail = (event as CustomEvent<{ requestId?: string; location?: ResolvedSource | null }>)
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
 * Resolves a DOM element synchronously using cached source maps when available
 * (warming the source-map cache in the background for hover feedback).
 *
 * @param element - Hovered or dragged DOM element.
 * @returns SourceLocation or null.
 */
function resolveElementLocation(element: Element): SourceLocation | null {
  const raw = resolveElementRaw(element);
  if (!raw) {
    return null;
  }
  const clean = stripCompiledUrl(raw);
  return raw.compiledUrl ? mapLocationFromCache(clean, raw.compiledUrl) : clean;
}

/**
 * Resolves a DOM element asynchronously, ensuring any React 19 `_debugStack`
 * inline source map is fetched and decoded before beaming to VS Code.
 *
 * @param element - Clicked DOM element.
 * @returns Promise resolving to the mapped SourceLocation or null.
 */
async function resolveElementLocationAsync(element: Element): Promise<SourceLocation | null> {
  const raw = resolveElementRaw(element);
  if (!raw) {
    return null;
  }
  const clean = stripCompiledUrl(raw);
  if (raw.compiledUrl) {
    return mapLocationWithSourceMap(clean, raw.compiledUrl);
  }
  return clean;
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
    const idSuffix = element.id ? `#${element.id}` : "";
    return `<${tag}${idSuffix}> (source search)`;
  }
  return `<${tag}> ${formatLocationBadge(location)}`;
}

function isOwnUiTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-click-to-code-ui="true"]') !== null;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function closeCommentComposer(): void {
  commentLayer.closeComposer();
  toolbar.avoidRect(null);
}

function renderCommentState(): void {
  commentLayer.renderComments(comments, {
    onEdit: (comment) => {
      openEditComment(comment);
    },
    onDelete: (id) => {
      comments = comments.filter((item) => item.id !== id);
      closeCommentComposer();
      renderCommentState();
    },
  });

  if (toolbarVisible) {
    toolbar.render(activeTool, comments.length, isSavingComments);
  }
}

function openEditComment(comment: PageComment): void {
  const composerRect = commentLayer.openComposer({
    anchorRect: comment.rect,
    locations: comment.locations,
    elements: comment.elements,
    initialText: comment.text,
    onSave: (updatedText) => {
      toolbar.avoidRect(null);
      comments = comments.map((item) =>
        item.id === comment.id ? { ...item, text: updatedText } : item,
      );
      renderCommentState();
    },
    onCancel: () => {
      toolbar.avoidRect(null);
    },
  });
  toolbar.avoidRect(composerRect);
}

function saveAllCommentsToVsCode(): void {
  if (comments.length === 0 || isSavingComments) {
    return;
  }

  isSavingComments = true;
  if (toolbarVisible) {
    toolbar.render(activeTool, comments.length, true);
  }

  const payload: CommentEntry[] = comments.map((comment) => ({
    id: comment.id,
    text: comment.text,
    locations: comment.locations,
    ...(comment.elements && comment.elements.length > 0 ? { elements: comment.elements } : {}),
  }));

  chrome.runtime.sendMessage(
    {
      type: ExtensionMessageType.SaveComments,
      comments: payload,
      origin: window.location.origin,
      pageUrl: window.location.href,
    },
    (response: { ok?: boolean; message?: string } | undefined) => {
      isSavingComments = false;
      if (toolbarVisible) {
        toolbar.render(activeTool, comments.length, false);
      }

      if (chrome.runtime.lastError) {
        overlay.showToast(
          `Click to Code error: ${chrome.runtime.lastError.message}`,
          ToastTone.Error,
        );
        return;
      }

      if (response?.ok) {
        overlay.showToast(
          `Saved ${comments.length} comment${comments.length === 1 ? "" : "s"} to VS Code`,
          ToastTone.Success,
        );
      } else {
        overlay.showToast(
          `Click to Code: ${response?.message ?? "Failed to save comments to VS Code"}`,
          ToastTone.Error,
        );
      }
    },
  );
}

function computeDragViewportRect(x1: number, y1: number, x2: number, y2: number): ViewportRect {
  return {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

function handleInspectMouseMove(event: MouseEvent): void {
  if (activeTool !== ActiveTool.Inspect) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element) || isOwnUiTarget(target)) {
    overlay.hideHighlight();
    return;
  }
  overlay.highlight(target, formatHoverLabel(target));
}

function handleInspectClick(event: MouseEvent): void {
  if (activeTool !== ActiveTool.Inspect) {
    return;
  }
  const target = event.target;
  if (!(target instanceof Element) || isOwnUiTarget(target)) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();

  setActiveTool(ActiveTool.None);

  void resolveElementLocationAsync(target).then((location) => {
    if (!location) {
      const fingerprint = captureElementFingerprint(target, window.location.pathname);
      chrome.runtime.sendMessage(
        {
          type: ExtensionMessageType.SearchElement,
          element: fingerprint,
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
            overlay.showToast(`Found <${fingerprint.tag}> in VS Code`, ToastTone.Success);
          } else {
            overlay.showToast(
              `Click to Code: ${response?.message ?? `Could not find <${fingerprint.tag}> in project roots`}`,
              ToastTone.Error,
            );
          }
        },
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
  });
}

function handleCommentMouseDown(event: MouseEvent): void {
  if (activeTool !== ActiveTool.Comment || event.button !== 0) {
    return;
  }
  if (isOwnUiTarget(event.target)) {
    return;
  }

  event.preventDefault();
  closeCommentComposer();

  isDragging = true;
  dragStartX = event.clientX;
  dragStartY = event.clientY;
  commentLayer.updateMarquee({
    left: dragStartX,
    top: dragStartY,
    width: 0,
    height: 0,
  });
}

function handleCommentMouseMove(event: MouseEvent): void {
  if (!isDragging || activeTool !== ActiveTool.Comment) {
    return;
  }
  event.preventDefault();
  const rect = computeDragViewportRect(dragStartX, dragStartY, event.clientX, event.clientY);
  commentLayer.updateMarquee(rect);
}

function handleCommentMouseUp(event: MouseEvent): void {
  if (!isDragging || activeTool !== ActiveTool.Comment) {
    return;
  }

  isDragging = false;
  commentLayer.hideMarquee();
  suppressNextClick = true;
  setTimeout(() => {
    suppressNextClick = false;
  }, 50);

  const dragRect = computeDragViewportRect(dragStartX, dragStartY, event.clientX, event.clientY);
  const clickedElement =
    event.target instanceof Element && !isOwnUiTarget(event.target) ? event.target : null;

  let targetViewportRect = dragRect;
  let matchedElements: Element[];

  if (dragRect.width < MIN_DRAG_DISTANCE_PX && dragRect.height < MIN_DRAG_DISTANCE_PX) {
    // Small click without dragging: wrap the clicked element directly.
    if (clickedElement) {
      const elRect = clickedElement.getBoundingClientRect();
      targetViewportRect = {
        left: elRect.left,
        top: elRect.top,
        width: elRect.width,
        height: elRect.height,
      };
      matchedElements = [clickedElement];
    } else {
      matchedElements = [];
    }
  } else {
    matchedElements = collectElementsInRect(dragRect);
  }

  const docRect: CommentRect = {
    left: targetViewportRect.left + window.scrollX,
    top: targetViewportRect.top + window.scrollY,
    width: Math.max(targetViewportRect.width, 20),
    height: Math.max(targetViewportRect.height, 20),
  };

  void Promise.all(matchedElements.map((el) => resolveElementLocationAsync(el))).then(
    (resolvedList) => {
      const locations = deduplicateLocations(
        resolvedList.filter((loc): loc is SourceLocation => loc !== null),
      );
      const elements: ElementFingerprint[] | undefined =
        locations.length === 0 && matchedElements.length > 0
          ? matchedElements
              .slice(0, 6)
              .map((el) => captureElementFingerprint(el, window.location.pathname))
          : undefined;

      const composerRect = commentLayer.openComposer({
        anchorRect: docRect,
        locations,
        elements,
        onSave: (text) => {
          toolbar.avoidRect(null);
          commentCounter += 1;
          comments = [
            ...comments,
            {
              id: `comment-${commentCounter}`,
              text,
              rect: docRect,
              locations,
              elements,
            },
          ];
          renderCommentState();
        },
        onCancel: () => {
          toolbar.avoidRect(null);
        },
      });
      toolbar.avoidRect(composerRect);
    },
  );
}

function handleCommentClickCapture(event: MouseEvent): void {
  if (activeTool !== ActiveTool.Comment || isOwnUiTarget(event.target)) {
    return;
  }
  if (suppressNextClick) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }
}

function handleGlobalKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    if (commentLayer.isComposerOpen()) {
      event.preventDefault();
      event.stopPropagation();
      closeCommentComposer();
      return;
    }
    if (activeTool !== ActiveTool.None || toolbarVisible) {
      event.preventDefault();
      event.stopPropagation();
      closeToolbarAndTools();
      overlay.showToast("Click to Code closed", ToastTone.Info);
      return;
    }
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
  if (activeTool === ActiveTool.None && isEditableElement(event.target)) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  if (activeTool === ActiveTool.Inspect) {
    setActiveTool(ActiveTool.None);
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

function detachToolListeners(): void {
  document.documentElement.style.cursor = "";
  window.removeEventListener("mousemove", handleInspectMouseMove, true);
  window.removeEventListener("click", handleInspectClick, true);
  window.removeEventListener("mousedown", handleCommentMouseDown, true);
  window.removeEventListener("mousemove", handleCommentMouseMove, true);
  window.removeEventListener("mouseup", handleCommentMouseUp, true);
  window.removeEventListener("click", handleCommentClickCapture, true);
  overlay.hideHighlight();
  commentLayer.hideMarquee();
  isDragging = false;
}

/**
 * Switches between Inspect mode, Comment mode, and idle while keeping the
 * bottom toolbar synchronized.
 *
 * @param nextTool - Tool mode to activate.
 */
function setActiveTool(nextTool: ActiveTool): void {
  detachToolListeners();
  closeCommentComposer();
  activeTool = nextTool;
  lastToggleTimestamp = Date.now();

  if (nextTool === ActiveTool.Inspect) {
    toolbarVisible = true;
    document.documentElement.style.cursor = "crosshair";
    window.addEventListener("mousemove", handleInspectMouseMove, true);
    window.addEventListener("click", handleInspectClick, true);
    overlay.showToast("Inspect Mode: click an element to open in VS Code (Esc to close)", ToastTone.Info);
  } else if (nextTool === ActiveTool.Comment) {
    toolbarVisible = true;
    document.documentElement.style.cursor = "crosshair";
    window.addEventListener("mousedown", handleCommentMouseDown, true);
    window.addEventListener("mousemove", handleCommentMouseMove, true);
    window.addEventListener("mouseup", handleCommentMouseUp, true);
    window.addEventListener("click", handleCommentClickCapture, true);
    overlay.showToast("Comment Mode: drag to select an area and type a comment", ToastTone.Info);
  }

  if (toolbarVisible) {
    toolbar.render(activeTool, comments.length, isSavingComments);
  }
  renderCommentState();
}

function closeToolbarAndTools(): void {
  detachToolListeners();
  closeCommentComposer();
  activeTool = ActiveTool.None;
  toolbarVisible = false;
  toolbar.hide();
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
      sendResponse({ active: activeTool === ActiveTool.Inspect });
      return;
    }
    const nextTool = activeTool === ActiveTool.Inspect ? ActiveTool.None : ActiveTool.Inspect;
    setActiveTool(nextTool);
    sendResponse({ active: activeTool === ActiveTool.Inspect });
    return;
  }
  if (message.type === ExtensionMessageType.OpenCommentMode) {
    setActiveTool(ActiveTool.Comment);
    sendResponse({ active: true });
    return;
  }
  if (message.type === ExtensionMessageType.SetPickerActive) {
    setActiveTool(message.active ? ActiveTool.Inspect : ActiveTool.None);
    sendResponse({ active: activeTool === ActiveTool.Inspect });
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
