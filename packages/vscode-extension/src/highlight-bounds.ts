import type { RevealMessage } from "@click-to-code/protocol";

/**
 * Zero-based coordinate pair calculated from a 1-based RevealMessage.
 */
export interface HighlightBounds {
  startLine: number;
  startChar: number;
  endLine: number;
  endChar: number;
}

/**
 * Converts a 1-based RevealMessage into clamped 0-based line/character bounds.
 *
 * @param message - Incoming reveal payload with 1-based coordinates.
 * @param lineCount - Total line count of the target document.
 * @param getLineLength - Returns the character length of a 0-based line index.
 * @returns Clamped 0-based bounds safe to construct a `vscode.Range`.
 * @example
 * computeHighlightBounds({ type: MessageType.Reveal, file: "a.ts", line: 2, column: 3 }, 10, () => 20);
 */
export function computeHighlightBounds(
  message: RevealMessage,
  lineCount: number,
  getLineLength: (lineIndex: number) => number,
): HighlightBounds {
  const maxLine = Math.max(0, lineCount - 1);
  const startLine = Math.min(Math.max(0, message.line - 1), maxLine);
  const startLineLength = getLineLength(startLine);
  const startChar =
    message.column !== undefined
      ? Math.min(Math.max(0, message.column - 1), startLineLength)
      : 0;

  const endLine =
    message.endLine !== undefined
      ? Math.min(Math.max(startLine, message.endLine - 1), maxLine)
      : startLine;
  const endLineLength = getLineLength(endLine);
  const endChar =
    message.endColumn !== undefined
      ? Math.min(Math.max(0, message.endColumn - 1), endLineLength)
      : endLineLength;

  return { startLine, startChar, endLine, endChar };
}
