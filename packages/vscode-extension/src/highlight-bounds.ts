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

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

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

function lineCharToOffset(lines: readonly string[], line: number, char: number): number {
  let offset = 0;
  for (let i = 0; i < line && i < lines.length; i += 1) {
    offset += lines[i].length + 1;
  }
  return offset + Math.min(char, lines[line]?.length ?? 0);
}

function offsetToLineChar(text: string, offset: number): { line: number; char: number } {
  let line = 0;
  let lastNewline = -1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, char: offset - lastNewline - 1 };
}

function findTagCloseBracket(text: string, startOffset: number): number {
  let quote: string | null = null;
  let braceDepth = 0;

  for (let i = startOffset + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === "\\" && i + 1 < text.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      braceDepth += 1;
    } else if (ch === "}" && braceDepth > 0) {
      braceDepth -= 1;
    } else if (ch === ">" && braceDepth === 0) {
      return i;
    }
  }
  return -1;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * When a RevealMessage only specifies a single start line (e.g. React 19 `_debugStack`
 * without `vite-plugin-source-attr`), checks whether that line opens a JSX/HTML
 * element (`<section ...>`) and expands the bounds to its matching closing tag (`</section>`).
 *
 * @param documentText - Full source text of the opened file.
 * @param bounds - Initial 0-based HighlightBounds.
 * @returns Expanded HighlightBounds covering the full element block, or original bounds.
 */
export function expandSingleLineTagBounds(
  documentText: string,
  bounds: HighlightBounds,
): HighlightBounds {
  if (bounds.endLine > bounds.startLine) {
    return bounds;
  }

  const normalized = documentText.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const lineText = lines[bounds.startLine];
  if (!lineText) {
    return bounds;
  }

  // Locate `<TagName` at or after `startChar` on the start line (fallback to first `<TagName` on line).
  const tagRegex = /<([A-Za-z][A-Za-z0-9_.-]*)(?=[\s/>]|$)/g;
  let tagMatch: RegExpExecArray | null = null;
  let candidate: RegExpExecArray | null = tagRegex.exec(lineText);
  while (candidate !== null) {
    if (candidate.index >= bounds.startChar || tagMatch === null) {
      tagMatch = candidate;
      if (candidate.index >= bounds.startChar) {
        break;
      }
    }
    candidate = tagRegex.exec(lineText);
  }

  if (!tagMatch) {
    return bounds;
  }

  const tagName = tagMatch[1];
  const openStartOffset = lineCharToOffset(lines, bounds.startLine, tagMatch.index);
  const openEndBracket = findTagCloseBracket(normalized, openStartOffset);
  if (openEndBracket < 0) {
    return bounds;
  }

  const isSelfClosing =
    normalized[openEndBracket - 1] === "/" || VOID_TAGS.has(tagName.toLowerCase());
  if (isSelfClosing) {
    const endPos = offsetToLineChar(normalized, openEndBracket + 1);
    return {
      startLine: bounds.startLine,
      startChar: tagMatch.index,
      endLine: endPos.line,
      endChar: endPos.char,
    };
  }

  const openPattern = new RegExp(`^<${escapeRegExp(tagName)}(?=[\\s/>])`);
  const closePattern = new RegExp(`^</${escapeRegExp(tagName)}\\s*>`);
  let depth = 1;
  let cursor = openEndBracket + 1;

  while (cursor < normalized.length && depth > 0) {
    const lt = normalized.indexOf("<", cursor);
    if (lt < 0) {
      break;
    }
    const slice = normalized.slice(lt);
    const closeHit = closePattern.exec(slice);
    if (closeHit) {
      depth -= 1;
      const closeEnd = lt + closeHit[0].length;
      if (depth === 0) {
        const endPos = offsetToLineChar(normalized, closeEnd);
        return {
          startLine: bounds.startLine,
          startChar: tagMatch.index,
          endLine: endPos.line,
          endChar: endPos.char,
        };
      }
      cursor = closeEnd;
      continue;
    }
    if (openPattern.test(slice)) {
      const nestedEnd = findTagCloseBracket(normalized, lt);
      if (nestedEnd < 0) {
        break;
      }
      if (normalized[nestedEnd - 1] !== "/") {
        depth += 1;
      }
      cursor = nestedEnd + 1;
      continue;
    }
    cursor = lt + 1;
  }

  return bounds;
}
