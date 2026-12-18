/**
 * Parsed source file position using 1-based line and column numbers.
 */
export interface SourceLocation {
  file: string;
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
}

const MAX_COLON_SUFFIX_PARTS = 2;

/**
 * Checks whether a value is a positive 1-based integer.
 *
 * @param value - Candidate number to check.
 * @returns True when value is an integer >= 1.
 * @example
 * isPositiveInteger(1); // true
 * isPositiveInteger(0); // false
 */
export function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/**
 * Parses a positive base-10 integer segment from a source location suffix.
 *
 * @param segment - Substring expected to contain only ASCII digits.
 * @returns Parsed positive integer, or null when invalid.
 * @example
 * parsePositiveSegment("42"); // 42
 * parsePositiveSegment("0"); // null
 */
function parsePositiveSegment(segment: string): number | null {
  if (!/^\d+$/.test(segment)) {
    return null;
  }
  const parsed = Number.parseInt(segment, 10);
  return isPositiveInteger(parsed) ? parsed : null;
}

/**
 * Parses a source location string in `path:line` or `path:line:col` format.
 * Supports Windows drive letters (e.g. `C:\src\App.tsx:12:4`) by scanning
 * numeric segments from the end of the string.
 *
 * @param raw - Raw location string such as `src/App.tsx:10:5`.
 * @returns Parsed SourceLocation object, or null when the input is malformed.
 * @example
 * parseSourceLocation("src/App.tsx:12:4");
 * // { file: "src/App.tsx", line: 12, column: 4 }
 */
export function parseSourceLocation(raw: string): SourceLocation | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  // Peel up to two trailing `:digits` segments so Windows drive colons and
  // colons inside directory names are preserved in the file path.
  const trailingNumbers: number[] = [];
  let remaining = trimmed;

  for (let i = 0; i < MAX_COLON_SUFFIX_PARTS; i += 1) {
    const colonIndex = remaining.lastIndexOf(":");
    if (colonIndex < 0) {
      break;
    }

    const candidate = remaining.slice(colonIndex + 1);
    const parsed = parsePositiveSegment(candidate);
    if (parsed === null) {
      break;
    }

    trailingNumbers.unshift(parsed);
    remaining = remaining.slice(0, colonIndex);
  }

  if (trailingNumbers.length === 0) {
    return null;
  }

  const file = remaining.trim();
  if (file.length === 0) {
    return null;
  }

  const [line, column] = trailingNumbers;
  if (column !== undefined) {
    return { file, line, column };
  }
  return { file, line };
}

/**
 * Formats a SourceLocation back into `path:line` or `path:line:col` form.
 *
 * @param location - SourceLocation object to serialize.
 * @returns Formatted location string.
 * @example
 * formatSourceLocation({ file: "src/App.tsx", line: 12, column: 4 });
 * // "src/App.tsx:12:4"
 */
export function formatSourceLocation(location: SourceLocation): string {
  if (location.column !== undefined) {
    return `${location.file}:${location.line}:${location.column}`;
  }
  return `${location.file}:${location.line}`;
}
