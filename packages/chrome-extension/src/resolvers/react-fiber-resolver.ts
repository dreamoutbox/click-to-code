import { isPositiveInteger } from "@click-to-code/protocol";
import type { ResolvedSource, SourceResolver } from "./source-resolver.js";

interface ReactDebugSource {
  fileName?: unknown;
  lineNumber?: unknown;
  columnNumber?: unknown;
}

interface ReactFiberNode {
  _debugSource?: ReactDebugSource | null;
  _debugStack?: { stack?: unknown } | null;
  _debugOwner?: ReactFiberNode | null;
  return?: ReactFiberNode | null;
}

const MAX_FIBER_DEPTH = 40;
const REACT_FIBER_PREFIXES = ["__reactFiber$", "__reactInternalInstance$"];
const IGNORED_STACK_PATTERNS = [
  "node_modules",
  "/@vite/",
  "/@react-refresh",
  "react-dom",
  "react_jsx",
  "chrome-extension://",
  "extensions://",
];
const STACK_FRAME_REGEX = /(?:at\s+(?:.+?\s+\()?|@)(https?:\/\/[^)\s]+|\/[^)\s]+):(\d+):(\d+)\)?/;

/**
 * Extracts a SourceLocation from a React <= 18 fiber's `_debugSource` metadata.
 *
 * @param source - Candidate `_debugSource` object from React dev mode.
 * @returns Normalized SourceLocation or null.
 */
function extractDebugSource(source: ReactDebugSource | null | undefined): ResolvedSource | null {
  if (!source || typeof source.fileName !== "string" || source.fileName.trim().length === 0) {
    return null;
  }
  if (!isPositiveInteger(source.lineNumber)) {
    return null;
  }

  const location: ResolvedSource = {
    file: source.fileName.trim(),
    line: source.lineNumber,
  };
  if (isPositiveInteger(source.columnNumber)) {
    location.column = source.columnNumber;
  }
  return location;
}

/**
 * Normalizes a browser stack frame URL (e.g. `http://localhost:3000/src/App.tsx?t=123`)
 * into a workspace-relative source path (`src/App.tsx`).
 *
 * @param rawUrl - URL or path captured from an Error stack frame.
 * @returns Cleaned relative path, or null when not a user source file.
 */
function normalizeStackFile(rawUrl: string): string | null {
  const withoutQuery = rawUrl.split("?")[0].split("#")[0];
  if (IGNORED_STACK_PATTERNS.some((pattern) => withoutQuery.includes(pattern))) {
    return null;
  }

  let filePath = withoutQuery;
  if (/^https?:\/\//i.test(withoutQuery)) {
    try {
      filePath = new URL(withoutQuery).pathname;
    } catch {
      return null;
    }
  }

  // Strip Vite's `/@fs/` prefix (keeps absolute filesystem path) or leading `/` for relative paths.
  if (filePath.startsWith("/@fs/")) {
    filePath = filePath.slice("/@fs".length);
  } else {
    filePath = filePath.replace(/^\/+/, "");
  }

  return filePath.length > 0 ? filePath : null;
}

/**
 * Extracts the first user-code SourceLocation from a React 19 dev-mode
 * `fiber._debugStack` Error stack trace.
 *
 * @param debugStack - Candidate `_debugStack` object from React 19 dev mode.
 * @returns Parsed SourceLocation or null.
 * @example
 * extractDebugStack({ stack: "Error\n  at App (http://localhost:3000/src/App.tsx:12:5)" });
 */
export function extractDebugStack(
  debugStack: { stack?: unknown } | null | undefined,
): ResolvedSource | null {
  if (!debugStack || typeof debugStack.stack !== "string") {
    return null;
  }

  const lines = debugStack.stack.split("\n");
  for (const rawLine of lines) {
    const match = STACK_FRAME_REGEX.exec(rawLine);
    if (!match) {
      continue;
    }
    const rawUrl = match[1];
    const file = normalizeStackFile(rawUrl);
    if (!file) {
      continue;
    }
    const line = Number.parseInt(match[2], 10);
    const column = Number.parseInt(match[3], 10);
    if (!isPositiveInteger(line)) {
      continue;
    }
    const compiledUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined;
    const resolved: ResolvedSource = isPositiveInteger(column)
      ? { file, line, column }
      : { file, line };
    if (compiledUrl) {
      resolved.compiledUrl = compiledUrl;
    }
    return resolved;
  }

  return null;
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
 * looking for React <= 18 `_debugSource` or React 19 `_debugStack` metadata.
 *
 * @param startFiber - Fiber attached to the hovered/clicked DOM element.
 * @returns Resolved SourceLocation or null.
 */
function walkFiberForSource(startFiber: ReactFiberNode): ResolvedSource | null {
  let cursor: ReactFiberNode | null | undefined = startFiber;
  for (let depth = 0; depth < MAX_FIBER_DEPTH && cursor; depth += 1) {
    const direct =
      extractDebugSource(cursor._debugSource) ?? extractDebugStack(cursor._debugStack);
    if (direct !== null) {
      return direct;
    }
    const ownerSource =
      extractDebugSource(cursor._debugOwner?._debugSource) ??
      extractDebugStack(cursor._debugOwner?._debugStack);
    if (ownerSource !== null) {
      return ownerSource;
    }
    cursor = cursor.return;
  }
  return null;
}

/**
 * Resolves source locations from React dev-mode fiber debug metadata
 * (supports both React <= 18 `_debugSource` and React 19 `_debugStack`).
 */
export class ReactFiberResolver implements SourceResolver {
  public readonly name = "react-fiber";

  /**
   * Inspects `element` and its DOM ancestors for a React fiber with debug info.
   *
   * @param element - Starting DOM element.
   * @returns Resolved SourceLocation or null.
   */
  public resolve(element: Element): ResolvedSource | null {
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
