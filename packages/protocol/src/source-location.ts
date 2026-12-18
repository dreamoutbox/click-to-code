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

const LOCATION_SUFFIX_REGEX = /:(\d+)(?::(\d+))?(?:-(\d+)(?::(\d+))?)?$/;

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
 * Parses an optional numeric capture group into a positive 1-based integer.
 *
 * @param group - Regex capture group value.
 * @returns Positive integer, undefined when group is omitted, or null when invalid (e.g. 0).
 */
function parseOptionalPositiveGroup(group: string | undefined): number | undefined | null {
  if (group === undefined) {
    return undefined;
  }
  const parsed = Number.parseInt(group, 10);
  return isPositiveInteger(parsed) ? parsed : null;
}

/**
 * Parses a source location string in `path:line`, `path:line:col`,
 * `path:line-endLine`, or `path:line:col-endLine:endCol` format.
 * Preserves Windows drive letters and colons/hyphens inside file paths.
 *
 * @param raw - Raw location string such as `src/CounterCard.tsx:7:5-20:15`.
 * @returns Parsed SourceLocation object, or null when the input is malformed.
 * @example
 * parseSourceLocation("src/CounterCard.tsx:7:5-20:15");
 * // { file: "src/CounterCard.tsx", line: 7, column: 5, endLine: 20, endColumn: 15 }
 */
export function parseSourceLocation(raw: string): SourceLocation | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const match = LOCATION_SUFFIX_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const file = trimmed.slice(0, match.index).trim();
  if (file.length === 0) {
    return null;
  }

  const line = parseOptionalPositiveGroup(match[1]);
  const column = parseOptionalPositiveGroup(match[2]);
  const endLine = parseOptionalPositiveGroup(match[3]);
  const endColumn = parseOptionalPositiveGroup(match[4]);

  if (
    line === null ||
    line === undefined ||
    column === null ||
    endLine === null ||
    endColumn === null
  ) {
    return null;
  }

  if (endLine !== undefined && endLine < line) {
    return null;
  }

  const location: SourceLocation = { file, line };
  if (column !== undefined) {
    location.column = column;
  }
  if (endLine !== undefined) {
    location.endLine = endLine;
  }
  if (endColumn !== undefined) {
    location.endColumn = endColumn;
  }
  return location;
}

/**
 * Formats a SourceLocation back into `path:line[:col][-endLine[:endCol]]` form.
 *
 * @param location - SourceLocation object to serialize.
 * @returns Formatted location string.
 * @example
 * formatSourceLocation({ file: "src/App.tsx", line: 7, column: 5, endLine: 20, endColumn: 15 });
 * // "src/App.tsx:7:5-20:15"
 */
export function formatSourceLocation(location: SourceLocation): string {
  const start =
    location.column !== undefined
      ? `${location.file}:${location.line}:${location.column}`
      : `${location.file}:${location.line}`;

  if (location.endLine === undefined) {
    return start;
  }
  if (location.endColumn !== undefined) {
    return `${start}-${location.endLine}:${location.endColumn}`;
  }
  return `${start}-${location.endLine}`;
}
