import type { ElementFingerprint, SourceLocation } from "@click-to-code/protocol";
import type { CommentRect, PageComment } from "./page-comment.js";
import type { ViewportRect } from "./selection-matcher.js";

const LAYER_Z_INDEX = "2147483644";
const MARQUEE_Z_INDEX = "2147483645";
const COMPOSER_Z_INDEX = "2147483646";
const COMPOSER_WIDTH_PX = 290;
const ESTIMATED_COMPOSER_HEIGHT_PX = 160;

/**
 * Options for opening the inline comment composer/editor popover.
 */
export interface CommentComposerOptions {
  anchorRect: CommentRect;
  locations: SourceLocation[];
  elements?: ElementFingerprint[];
  initialText?: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}

/**
 * Callbacks invoked when interacting with saved comment bubbles on the page.
 */
export interface CommentRenderHandlers {
  onEdit: (comment: PageComment) => void;
  onDelete: (id: string) => void;
}

/**
 * Formats a compact file:line[-endLine] (or element tag/id fallback) summary
 * for display inside comment UI.
 *
 * @param locations - Source locations attached to a comment.
 * @param elements - Fallback DOM fingerprints for zero-plugin apps.
 * @returns Human-readable summary string.
 */
function formatLocationsSummary(
  locations: readonly SourceLocation[],
  elements?: readonly ElementFingerprint[],
): string {
  if (locations.length > 0) {
    return locations
      .map((loc) =>
        loc.endLine !== undefined && loc.endLine > loc.line
          ? `${loc.file}:${loc.line}-${loc.endLine}`
          : `${loc.file}:${loc.line}`,
      )
      .join(", ");
  }
  if (elements && elements.length > 0) {
    return elements
      .map((el) => (el.id ? `<${el.tag}#${el.id}>` : `<${el.tag}>`))
      .join(", ");
  }
  return "Page region (source search)";
}

/**
 * Creates an inline SVG trash icon for the saved comment bubble delete button.
 *
 * @returns Configured SVGElement.
 */
function createTrashIcon(): SVGSVGElement {
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const paths = [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14H6L5 6",
    "M10 11v6",
    "M14 11v6",
  ];
  for (const d of paths) {
    const path = document.createElementNS(svgNs, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

/**
 * Manages all in-page Comment Mode DOM visuals:
 * - Drag-select marquee rectangle.
 * - Saved comment selection highlights and editable bubbles with delete icons.
 * - Floating comment input box (Enter to save, Shift+Enter for newline).
 */
export class CommentLayer {
  private layerEl: HTMLDivElement | null = null;
  private marqueeEl: HTMLDivElement | null = null;
  private composerEl: HTMLDivElement | null = null;

  /**
   * Returns true while the comment input popover is open.
   */
  public isComposerOpen(): boolean {
    return this.composerEl !== null;
  }

  /**
   * Updates the visible drag-selection rectangle in viewport coordinates.
   *
   * @param rect - Current drag box in viewport coordinates.
   */
  public updateMarquee(rect: ViewportRect): void {
    if (!this.marqueeEl) {
      const el = document.createElement("div");
      el.dataset.clickToCodeUi = "true";
      Object.assign(el.style, {
        position: "fixed",
        zIndex: MARQUEE_Z_INDEX,
        pointerEvents: "none",
        border: "2px dashed #f59e0b",
        background: "rgba(245, 158, 11, 0.14)",
        borderRadius: "3px",
        boxSizing: "border-box",
      });
      document.documentElement.appendChild(el);
      this.marqueeEl = el;
    }

    this.marqueeEl.style.display = "block";
    this.marqueeEl.style.left = `${rect.left}px`;
    this.marqueeEl.style.top = `${rect.top}px`;
    this.marqueeEl.style.width = `${rect.width}px`;
    this.marqueeEl.style.height = `${rect.height}px`;
  }

  /**
   * Hides the drag-selection marquee.
   */
  public hideMarquee(): void {
    if (this.marqueeEl) {
      this.marqueeEl.style.display = "none";
    }
  }

  /**
   * Closes and removes any open comment input popover.
   */
  public closeComposer(): void {
    if (this.composerEl) {
      this.composerEl.remove();
      this.composerEl = null;
    }
  }

  /**
   * Opens the floating comment textarea near `options.anchorRect` to create
   * or edit a comment. Pressing Enter saves; Shift+Enter inserts a newline;
   * Escape cancels.
   *
   * @param options - Anchor position, resolved locations, initial text, and callbacks.
   */
  public openComposer(options: CommentComposerOptions): ViewportRect {
    this.closeComposer();

    const card = document.createElement("div");
    card.dataset.clickToCodeUi = "true";

    const maxLeft = Math.max(8, window.scrollX + window.innerWidth - COMPOSER_WIDTH_PX - 12);
    const left = Math.min(Math.max(8, options.anchorRect.left), maxLeft);
    const belowTop = options.anchorRect.top + options.anchorRect.height + 8;
    const viewportBottom = window.scrollY + window.innerHeight;
    const fitsBelow = belowTop + ESTIMATED_COMPOSER_HEIGHT_PX <= viewportBottom - 12;
    const aboveTop = options.anchorRect.top - ESTIMATED_COMPOSER_HEIGHT_PX - 8;
    const top = !fitsBelow && aboveTop >= window.scrollY + 12 ? aboveTop : belowTop;

    Object.assign(card.style, {
      position: "absolute",
      left: `${left}px`,
      top: `${top}px`,
      width: `${COMPOSER_WIDTH_PX}px`,
      zIndex: COMPOSER_Z_INDEX,
      background: "#111827",
      color: "#f9fafb",
      border: "1px solid rgba(245, 158, 11, 0.7)",
      borderRadius: "8px",
      padding: "10px",
      boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45)",
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: "12px",
      boxSizing: "border-box",
    });

    const sourceBadge = document.createElement("div");
    sourceBadge.textContent = formatLocationsSummary(options.locations, options.elements);
    Object.assign(sourceBadge.style, {
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
      fontSize: "11px",
      color: "#fcd34d",
      marginBottom: "6px",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    });
    sourceBadge.title = sourceBadge.textContent;

    const textarea = document.createElement("textarea");
    textarea.value = options.initialText ?? "";
    textarea.rows = 3;
    textarea.placeholder = "Add comment... (Enter to save, Shift+Enter newline)";
    Object.assign(textarea.style, {
      width: "100%",
      boxSizing: "border-box",
      padding: "6px 8px",
      borderRadius: "4px",
      border: "1px solid rgba(255, 255, 255, 0.2)",
      background: "#1f2937",
      color: "#ffffff",
      fontFamily: "inherit",
      fontSize: "12px",
      resize: "vertical",
      outline: "none",
      marginBottom: "8px",
    });

    const footer = document.createElement("div");
    Object.assign(footer.style, {
      display: "flex",
      justifyContent: "flex-end",
      gap: "6px",
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    Object.assign(cancelBtn.style, {
      padding: "5px 10px",
      border: "none",
      borderRadius: "4px",
      background: "rgba(255, 255, 255, 0.1)",
      color: "#e5e7eb",
      cursor: "pointer",
      fontSize: "12px",
    });

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.textContent = "Save";
    Object.assign(saveBtn.style, {
      padding: "5px 10px",
      border: "none",
      borderRadius: "4px",
      background: "#f59e0b",
      color: "#111827",
      fontWeight: "600",
      cursor: "pointer",
      fontSize: "12px",
    });

    const commit = (): void => {
      const value = textarea.value.trim();
      if (value.length === 0) {
        textarea.focus();
        return;
      }
      this.closeComposer();
      options.onSave(value);
    };

    const cancel = (): void => {
      this.closeComposer();
      options.onCancel();
    };

    textarea.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        commit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        cancel();
      }
    });

    saveBtn.addEventListener("click", commit);
    cancelBtn.addEventListener("click", cancel);

    footer.append(cancelBtn, saveBtn);
    card.append(sourceBadge, textarea, footer);
    document.documentElement.appendChild(card);
    this.composerEl = card;

    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);

    const rect = card.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  }

  /**
   * Renders all saved comment boxes and clickable editable bubbles with delete icons.
   *
   * @param comments - Current list of saved PageComments.
   * @param handlers - Edit and delete callbacks.
   */
  public renderComments(
    comments: readonly PageComment[],
    handlers: CommentRenderHandlers,
  ): void {
    this.ensureLayer();
    if (!this.layerEl) {
      return;
    }
    this.layerEl.innerHTML = "";

    comments.forEach((comment, index) => {
      const box = document.createElement("div");
      box.dataset.clickToCodeUi = "true";
      Object.assign(box.style, {
        position: "absolute",
        left: `${comment.rect.left}px`,
        top: `${comment.rect.top}px`,
        width: `${Math.max(comment.rect.width, 16)}px`,
        height: `${Math.max(comment.rect.height, 16)}px`,
        border: "2px solid #f59e0b",
        background: "rgba(245, 158, 11, 0.12)",
        borderRadius: "4px",
        boxSizing: "border-box",
        pointerEvents: "none",
      });

      const bubble = document.createElement("div");
      bubble.dataset.clickToCodeUi = "true";
      bubble.title = `${comment.text}\n(${formatLocationsSummary(comment.locations, comment.elements)})\nClick to edit`;
      const bubbleTop = Math.max(4, comment.rect.top - 28);
      Object.assign(bubble.style, {
        position: "absolute",
        left: `${comment.rect.left}px`,
        top: `${bubbleTop}px`,
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        maxWidth: "280px",
        padding: "3px 6px 3px 4px",
        borderRadius: "999px",
        background: "#111827",
        color: "#f9fafb",
        border: "1px solid #f59e0b",
        boxShadow: "0 4px 12px rgba(0, 0, 0, 0.35)",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontSize: "12px",
        cursor: "pointer",
        pointerEvents: "auto",
      });

      const badge = document.createElement("span");
      badge.textContent = String(index + 1);
      Object.assign(badge.style, {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "18px",
        height: "18px",
        borderRadius: "50%",
        background: "#f59e0b",
        color: "#111827",
        fontWeight: "700",
        fontSize: "11px",
        flexShrink: "0",
      });

      const textEl = document.createElement("span");
      textEl.textContent = comment.text;
      Object.assign(textEl.style, {
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        maxWidth: "200px",
      });

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.title = "Delete comment";
      deleteBtn.setAttribute("aria-label", "Delete comment");
      Object.assign(deleteBtn.style, {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: "20px",
        height: "20px",
        padding: "0",
        border: "none",
        borderRadius: "50%",
        background: "rgba(239, 68, 68, 0.18)",
        color: "#fca5a5",
        cursor: "pointer",
        flexShrink: "0",
      });
      deleteBtn.appendChild(createTrashIcon());

      deleteBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handlers.onDelete(comment.id);
      });

      bubble.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        handlers.onEdit(comment);
      });

      bubble.append(badge, textEl, deleteBtn);
      this.layerEl?.append(box, bubble);
    });
  }

  private ensureLayer(): void {
    if (this.layerEl) {
      return;
    }
    const container = document.createElement("div");
    container.dataset.clickToCodeUi = "true";
    Object.assign(container.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: "0",
      height: "0",
      zIndex: LAYER_Z_INDEX,
      pointerEvents: "none",
    });
    document.documentElement.appendChild(container);
    this.layerEl = container;
  }
}
