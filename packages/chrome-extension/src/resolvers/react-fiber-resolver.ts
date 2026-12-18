import { isPositiveInteger, type SourceLocation } from "@click-to-code/protocol";
import type { SourceResolver } from "./source-resolver.js";

interface ReactDebugSource {
  fileName?: unknown;
  lineNumber?: unknown;
  columnNumber?: unknown;
}

interface ReactFiberNode {
  _debugSource?: ReactDebugSource | null;
  _debugOwner?: ReactFiberNode | null;
  return?: ReactFiberNode | null;
}

const MAX_FIBER_DEPTH = 40;
const REACT_FIBER_PREFIXES = ["__reactFiber$", "__reactInternalInstance$"];

/**
 * Extracts a SourceLocation from a React fiber's `_debugSource` metadata.
 *
 * @param source - Candidate `_debugSource` object from React dev mode.
 * @returns Normalized SourceLocation or null.
 */
function extractDebugSource(source: ReactDebugSource | null | undefined): SourceLocation | null {
  if (!source || typeof source.fileName !== "string" || source.fileName.trim().length === 0) {
    return null;
  }
  if (!isPositiveInteger(source.lineNumber)) {
    return null;
  }

  const location: SourceLocation = {
    file: source.fileName.trim(),
    line: source.lineNumber,
  };
  if (isPositiveInteger(source.columnNumber)) {
    location.column = source.columnNumber;
  }
  return location;
}

/**
 * Finds the React internal fiber node attached to a DOM element in dev builds.
 *
 * @param element - DOM element to inspect.
 * @returns Fiber node if present, otherwise null.
 */
function findFiberOnElement(element: Element): ReactFiberNode | null {
  const record = element as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const matchesPrefix = REACT_FIBER_PREFIXES.some((prefix) => key.startsWith(prefix));
    if (matchesPrefix) {
      const value = record[key];
      if (value && typeof value === "object") {
        return value as ReactFiberNode;
      }
    }
  }
  return null;
}

/**
 * Walks React fiber parent (`return`) and owner (`_debugOwner`) pointers
 * looking for `_debugSource` metadata present in React <= 18 dev builds.
 *
 * @param startFiber - Fiber attached to the hovered/clicked DOM element.
 * @returns Resolved SourceLocation or null.
 */
function walkFiberForSource(startFiber: ReactFiberNode): SourceLocation | null {
  let cursor: ReactFiberNode | null | undefined = startFiber;
  for (let depth = 0; depth < MAX_FIBER_DEPTH && cursor; depth += 1) {
    const direct = extractDebugSource(cursor._debugSource);
    if (direct !== null) {
      return direct;
    }
    const ownerSource = extractDebugSource(cursor._debugOwner?._debugSource);
    if (ownerSource !== null) {
      return ownerSource;
    }
    cursor = cursor.return;
  }
  return null;
}

/**
 * Resolves source locations from React dev-mode fiber debug metadata.
 */
export class ReactFiberResolver implements SourceResolver {
  public readonly name = "react-fiber";

  /**
   * Inspects `element` and its DOM ancestors for a React fiber with `_debugSource`.
   *
   * @param element - Starting DOM element.
   * @returns Resolved SourceLocation or null.
   */
  public resolve(element: Element): SourceLocation | null {
    let current: Element | null = element;
    while (current !== null) {
      const fiber = findFiberOnElement(current);
      if (fiber !== null) {
        const location = walkFiberForSource(fiber);
        if (location !== null) {
          return location;
        }
      }
      current = current.parentElement;
    }
    return null;
  }
}
