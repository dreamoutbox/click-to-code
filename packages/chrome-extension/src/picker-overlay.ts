const OVERLAY_Z_INDEX = "2147483646";
const TOAST_Z_INDEX = "2147483647";
const TOAST_DURATION_MS = 2800;

/**
 * Severity levels for in-page feedback toasts.
 */
export enum ToastTone {
  Info = "info",
  Success = "success",
  Error = "error",
}

/**
 * Renders a non-intrusive hover outline, floating tag label, and transient
 * status toast on the inspected page without interfering with pointer events.
 */
export class PickerOverlay {
  private boxEl: HTMLDivElement | null = null;
  private labelEl: HTMLDivElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Highlights the bounding rectangle of the hovered DOM element.
   *
   * @param element - Element currently under the cursor.
   * @param label - Caption text such as `<button> src/App.tsx:12`.
   */
  public highlight(element: Element, label: string): void {
    this.ensureElements();
    if (!this.boxEl || !this.labelEl) {
      return;
    }

    const rect = element.getBoundingClientRect();
    this.boxEl.style.display = "block";
    this.boxEl.style.left = `${rect.left}px`;
    this.boxEl.style.top = `${rect.top}px`;
    this.boxEl.style.width = `${rect.width}px`;
    this.boxEl.style.height = `${rect.height}px`;

    this.labelEl.style.display = "block";
    this.labelEl.textContent = label;

    const labelTop = rect.top > 28 ? rect.top - 24 : rect.bottom + 4;
    this.labelEl.style.left = `${Math.max(4, rect.left)}px`;
    this.labelEl.style.top = `${Math.max(4, labelTop)}px`;
  }

  /**
   * Hides the hover rectangle and caption while keeping any active toast visible.
   */
  public hideHighlight(): void {
    if (this.boxEl) {
      this.boxEl.style.display = "none";
    }
    if (this.labelEl) {
      this.labelEl.style.display = "none";
    }
  }

  /**
   * Displays a short-lived toast notification in the bottom-right corner.
   *
   * @param message - Text to show to the developer.
   * @param tone - Visual severity (info, success, or error).
   */
  public showToast(message: string, tone: ToastTone): void {
    if (!this.toastEl) {
      const el = document.createElement("div");
      el.dataset.clickToCodeUi = "true";
      Object.assign(el.style, {
        position: "fixed",
        right: "16px",
        bottom: "16px",
        zIndex: TOAST_Z_INDEX,
        padding: "8px 12px",
        borderRadius: "6px",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: "12px",
        color: "#ffffff",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
        pointerEvents: "none",
        maxWidth: "420px",
        wordBreak: "break-word",
      });
      document.documentElement.appendChild(el);
      this.toastEl = el;
    }

    const bgByTone: Record<ToastTone, string> = {
      [ToastTone.Info]: "#1f2937",
      [ToastTone.Success]: "#15803d",
      [ToastTone.Error]: "#b91c1c",
    };

    this.toastEl.style.background = bgByTone[tone];
    this.toastEl.textContent = message;
    this.toastEl.style.display = "block";

    if (this.toastTimer !== undefined) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      if (this.toastEl) {
        this.toastEl.style.display = "none";
      }
    }, TOAST_DURATION_MS);
  }

  /**
   * Removes overlay elements from the DOM.
   */
  public destroy(): void {
    this.hideHighlight();
    this.boxEl?.remove();
    this.labelEl?.remove();
    this.boxEl = null;
    this.labelEl = null;
  }

  private ensureElements(): void {
    if (!this.boxEl) {
      const box = document.createElement("div");
      box.dataset.clickToCodeUi = "true";
      Object.assign(box.style, {
        position: "fixed",
        zIndex: OVERLAY_Z_INDEX,
        pointerEvents: "none",
        border: "2px solid #2563eb",
        background: "rgba(37, 99, 235, 0.14)",
        borderRadius: "2px",
        boxSizing: "border-box",
        display: "none",
      });
      document.documentElement.appendChild(box);
      this.boxEl = box;
    }

    if (!this.labelEl) {
      const label = document.createElement("div");
      label.dataset.clickToCodeUi = "true";
      Object.assign(label.style, {
        position: "fixed",
        zIndex: OVERLAY_Z_INDEX,
        pointerEvents: "none",
        background: "#1d4ed8",
        color: "#ffffff",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: "11px",
        padding: "2px 6px",
        borderRadius: "3px",
        whiteSpace: "nowrap",
        maxWidth: "460px",
        overflow: "hidden",
        textOverflow: "ellipsis",
        display: "none",
      });
      document.documentElement.appendChild(label);
      this.labelEl = label;
    }
  }
}
