/**
 * Single text insertion patch applied in reverse offset order to preserve
 * original formatting and source line numbers.
 */
export interface TextInsertion {
  offset: number;
  text: string;
}

/**
 * Applies a list of insertions to `source` without disturbing earlier offsets.
 *
 * @param source - Original source text.
 * @param insertions - Insertions with byte/char offsets into `source`.
 * @returns Transformed source string.
 */
export function applyInsertions(source: string, insertions: readonly TextInsertion[]): string {
  if (insertions.length === 0) {
    return source;
  }

  const ordered = [...insertions].sort((a, b) => b.offset - a.offset);
  let output = source;
  for (const insertion of ordered) {
    output = output.slice(0, insertion.offset) + insertion.text + output.slice(insertion.offset);
  }
  return output;
}

/**
 * Computes 1-based line and column numbers for a character offset in `source`.
 *
 * @param source - Full file contents.
 * @param offset - 0-based character index.
 * @returns 1-based line and column pair.
 */
export function offsetToLineColumn(source: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lastNewlineIndex = -1;
  for (let i = 0; i < offset && i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      line += 1;
      lastNewlineIndex = i;
    }
  }
  return { line, column: offset - lastNewlineIndex };
}
