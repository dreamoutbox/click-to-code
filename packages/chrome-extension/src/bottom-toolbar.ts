import { ActiveTool } from "./active-tool.js";
import type { ViewportRect } from "./selection-matcher.js";

const TOOLBAR_Z_INDEX = "2147483647";
const TOOLBAR_SAFE_MARGIN_PX = 76;

/**
 * Vertical dock edge for the floating toolbar so it moves out of the way
 * whenever a comment box opens near the bottom or top of the viewport.
 */
export enum ToolbarDock {
  Bottom = "bottom",
  Top = "top",
}

/**
 * Callbacks fired by user clicks on the floating bottom menu bar.
 */
export interface BottomToolbarHandlers {
  onSelectTool: (tool: ActiveTool) => void;
  onSave: () => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Chooses whether the floating toolbar should dock at the top or bottom edge
 * so it avoids overlapping `blockedRect` within the current viewport.
 *
 * @param blockedRect - Viewport bounding rectangle to avoid, or null for default bottom dock.
 * @param viewportHeight - Current viewport height in pixels.
 * @returns Target ToolbarDock edge.
 * @example
 * chooseToolbarDock({ left: 40, top: 680, width: 320, height: 140 }, 800) // ToolbarDock.Top
 */
export function chooseToolbarDock(
  blockedRect: ViewportRect | null,
  viewportHeight: number,
): ToolbarDock {
  if (!blockedRect) {
    return ToolbarDock.Bottom;
  }

  const blocksBottom =
    blockedRect.top + blockedRect.height >= viewportHeight - TOOLBAR_SAFE_MARGIN_PX;
  const blocksTop = blockedRect.top <= TOOLBAR_SAFE_MARGIN_PX;

  if (blocksBottom && !blocksTop) {
    return ToolbarDock.Top;
  }
  if (blocksTop && !blocksBottom) {
    return ToolbarDock.Bottom;
  }
  if (blocksBottom && blocksTop) {
    const centerY = blockedRect.top + blockedRect.height / 2;
    return centerY > viewportHeight / 2 ? ToolbarDock.Top : ToolbarDock.Bottom;
  }
  return ToolbarDock.Bottom;
}

/**
 * Floating menu bar displayed on the page for switching between Inspect mode
 * and Comment mode, saving annotations to VS Code, or closing. Automatically
 * flips between bottom and top edges so it never blocks an open comment box.
 */
export class BottomToolbar {
  private rootEl: HTMLDivElement | null = null;
  private inspectBtn: HTMLButtonElement | null = null;
  private commentBtn: HTMLButtonElement | null = null;
  private saveBtn: HTMLButtonElement | null = null;
  private clearBtn: HTMLButtonElement | null = null;
  private dock: ToolbarDock = ToolbarDock.Bottom;
  private readonly handlers: BottomToolbarHandlers;

  constructor(handlers: BottomToolbarHandlers) {
    this.handlers = handlers;
  }

  /**
   * Renders or updates the floating menu bar with the current active tool,
   * saved comment count, and saving state.
   *
   * @param tool - Currently active tool.
   * @param commentCount - Number of saved in-page comments.
   * @param isSaving - True while transmitting comments to VS Code.
   */
  public render(tool: ActiveTool, commentCount: number, isSaving = false): void {
    this.ensureMounted();
    if (!this.rootEl || !this.inspectBtn || !this.commentBtn || !this.saveBtn || !this.clearBtn) {
      return;
    }

    this.rootEl.style.display = "flex";
    this.applyDockPosition();
    this.styleToolButton(this.inspectBtn, tool === ActiveTool.Inspect);
    this.styleToolButton(this.commentBtn, tool === ActiveTool.Comment);

    this.commentBtn.textContent = commentCount > 0 ? `Comment (${commentCount})` : "Comment";

    this.saveBtn.disabled = commentCount === 0 || isSaving;
    this.saveBtn.textContent = isSaving
      ? "Saving..."
      : commentCount > 0
        ? `Save (${commentCount})`
        : "Save";
    this.saveBtn.style.opacity = this.saveBtn.disabled ? "0.45" : "1";
    this.saveBtn.style.cursor = this.saveBtn.disabled ? "not-allowed" : "pointer";

    this.clearBtn.style.display = commentCount > 0 ? "inline-flex" : "none";
  }

  /**
   * Repositions the toolbar to the top or bottom edge so it does not overlap
   * `blockedRect` (e.g. an open comment composer popover). Pass `null` to
   * return to the default bottom edge.
   *
   * @param blockedRect - Viewport bounding rectangle to avoid, or null.
   */
  public avoidRect(blockedRect: ViewportRect | null): void {
    this.dock = chooseToolbarDock(blockedRect, window.innerHeight);
    this.applyDockPosition();
  }

  /**
   * Hides the floating toolbar and resets dock position to bottom.
   */
  public hide(): void {
    this.dock = ToolbarDock.Bottom;
    if (this.rootEl) {
      this.rootEl.style.display = "none";
      this.applyDockPosition();
    }
  }

  private applyDockPosition(): void {
    if (!this.rootEl) {
      return;
    }
    if (this.dock === ToolbarDock.Top) {
      this.rootEl.style.top = "16px";
      this.rootEl.style.bottom = "auto";
    } else {
      this.rootEl.style.bottom = "16px";
      this.rootEl.style.top = "auto";
    }
  }

  private ensureMounted(): void {
    if (this.rootEl) {
      return;
    }

    const bar = document.createElement("div");
    bar.dataset.clickToCodeUi = "true";
    Object.assign(bar.style, {
      position: "fixed",
      left: "50%",
      bottom: "16px",
      transform: "translateX(-50%)",
      zIndex: TOOLBAR_Z_INDEX,
      display: "none",
      alignItems: "center",
      gap: "6px",
      padding: "6px 8px",
      borderRadius: "999px",
      background: "#111827",
      color: "#f9fafb",
      border: "1px solid rgba(255, 255, 255, 0.14)",
      boxShadow: "0 10px 30px rgba(0, 0, 0, 0.45)",
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: "12px",
      userSelect: "none",
    });

    const inspectBtn = this.createButton("Inspect");
    inspectBtn.title = "Inspect Mode: click an element to jump to code (Alt+Shift+C)";
    inspectBtn.addEventListener("click", () => {
      this.handlers.onSelectTool(ActiveTool.Inspect);
    });

    const commentBtn = this.createButton("Comment");
    commentBtn.title = "Comment Mode: drag to select an area and add comments";
    commentBtn.addEventListener("click", () => {
      this.handlers.onSelectTool(ActiveTool.Comment);
    });

    const divider = document.createElement("div");
    Object.assign(divider.style, {
      width: "1px",
      height: "18px",
      background: "rgba(255, 255, 255, 0.16)",
      margin: "0 2px",
    });

    const saveBtn = this.createButton("Save");
    saveBtn.title = "Send all saved comments to VS Code panel";
    Object.assign(saveBtn.style, {
      background: "#16a34a",
      color: "#ffffff",
    });
    saveBtn.addEventListener("click", () => {
      if (!saveBtn.disabled) {
        this.handlers.onSave();
      }
    });

    const clearBtn = this.createButton("Clear");
    clearBtn.title = "Remove all comments on this page";
    Object.assign(clearBtn.style, {
      background: "transparent",
      color: "#fca5a5",
      display: "none",
    });
    clearBtn.addEventListener("click", () => {
      this.handlers.onClear();
    });

    const closeBtn = this.createButton("x");
    closeBtn.title = "Close Click to Code toolbar (Esc)";
    Object.assign(closeBtn.style, {
      background: "transparent",
      color: "#9ca3af",
      padding: "5px 8px",
      fontSize: "13px",
    });
    closeBtn.addEventListener("click", () => {
      this.handlers.onClose();
    });

    bar.append(inspectBtn, commentBtn, divider, saveBtn, clearBtn, closeBtn);
    document.documentElement.appendChild(bar);

    this.rootEl = bar;
    this.inspectBtn = inspectBtn;
    this.commentBtn = commentBtn;
    this.saveBtn = saveBtn;
    this.clearBtn = clearBtn;
  }

  private createButton(label: string): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    Object.assign(btn.style, {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      border: "none",
      borderRadius: "999px",
      padding: "6px 12px",
      fontSize: "12px",
      fontWeight: "600",
      cursor: "pointer",
      background: "rgba(255, 255, 255, 0.08)",
      color: "#e5e7eb",
      lineHeight: "1",
    });
    return btn;
  }

  private styleToolButton(button: HTMLButtonElement, active: boolean): void {
    button.style.background = active ? "#2563eb" : "rgba(255, 255, 255, 0.08)";
    button.style.color = active ? "#ffffff" : "#e5e7eb";
  }
}
