import type { RevealMessage } from "@click-to-code/protocol";
import * as vscode from "vscode";
import { computeHighlightBounds, expandSingleLineTagBounds } from "./highlight-bounds.js";

/**
 * Opens source documents, selects the target range, and applies a temporary
 * highlight decoration that clears automatically after a timeout.
 */
export class CodeHighlighter implements vscode.Disposable {
  private readonly decorationType: vscode.TextEditorDecorationType;
  private clearTimer: ReturnType<typeof setTimeout> | undefined;
  private activeEditor: vscode.TextEditor | undefined;

  constructor() {
    this.decorationType = vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: new vscode.ThemeColor("editor.findMatchHighlightBackground"),
      borderWidth: "1px",
      borderStyle: "solid",
      borderColor: new vscode.ThemeColor("editor.findMatchBorder"),
      overviewRulerColor: new vscode.ThemeColor("editorOverviewRuler.findMatchForeground"),
      overviewRulerLane: vscode.OverviewRulerLane.Center,
    });
  }

  /**
   * Opens the file at the specified location, scrolls it into view, selects the
   * range, and applies a temporary highlight decoration.
   *
   * @param filePath - Resolved absolute path on disk.
   * @param message - Reveal coordinates from the browser extension.
   * @param durationMs - Milliseconds before clearing the temporary highlight.
   */
  public async revealAndHighlight(
    filePath: string,
    message: RevealMessage,
    durationMs: number,
  ): Promise<void> {
    const uri = vscode.Uri.file(filePath);
    const document = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(document, {
      preview: false,
      preserveFocus: false,
    });

    const initialBounds = computeHighlightBounds(message, document.lineCount, (index) => {
      return document.lineAt(index).text.length;
    });
    const bounds =
      message.endLine === undefined
        ? expandSingleLineTagBounds(document.getText(), initialBounds)
        : initialBounds;

    const startPos = new vscode.Position(bounds.startLine, bounds.startChar);
    const endPos = new vscode.Position(bounds.endLine, bounds.endChar);
    const range = new vscode.Range(startPos, endPos);

    editor.selection = new vscode.Selection(startPos, endPos);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);

    this.clearCurrentHighlight();
    editor.setDecorations(this.decorationType, [range]);
    this.activeEditor = editor;

    this.clearTimer = setTimeout(() => {
      this.clearCurrentHighlight();
    }, durationMs);
  }

  /**
   * Clears any active decoration and releases VS Code resources.
   */
  public dispose(): void {
    this.clearCurrentHighlight();
    this.decorationType.dispose();
  }

  private clearCurrentHighlight(): void {
    if (this.clearTimer !== undefined) {
      clearTimeout(this.clearTimer);
      this.clearTimer = undefined;
    }
    if (this.activeEditor !== undefined) {
      this.activeEditor.setDecorations(this.decorationType, []);
      this.activeEditor = undefined;
    }
  }
}
