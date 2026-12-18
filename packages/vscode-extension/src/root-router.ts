import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { ErrorCode } from "@click-to-code/protocol";
import { isPathInsideRoot } from "./path-resolver.js";
import type { ResolvedProjectRoot } from "./project-root.js";
import { RouteOutcome } from "./route-outcome.js";

/**
 * A concrete file match paired with the project root that owns it.
 */
export interface RouteCandidate {
  filePath: string;
  root: ResolvedProjectRoot;
}

/**
 * Discriminated result produced by `routeRevealRequest`.
 */
export type RouteResult =
  | { outcome: RouteOutcome.Resolved; filePath: string; root: ResolvedProjectRoot }
  | { outcome: RouteOutcome.Ambiguous; candidates: RouteCandidate[] }
  | { outcome: RouteOutcome.Error; code: ErrorCode; message: string };

const LOOPBACK_HOST_REGEX = /^(localhost|127\.0\.0\.1|\[::1\]|::1)(?=:\d+$|$)/i;

/**
 * Canonicalizes an existing file path to resolve symlinks cleanly.
 *
 * @param targetPath - Absolute filesystem path.
 * @returns Realpath if available, otherwise resolved path.
 */
function canonicalizeExisting(targetPath: string): string {
  const normalized = resolve(targetPath);
  try {
    return realpathSync(normalized);
  } catch {
    return normalized;
  }
}

/**
 * Converts a simple glob pattern containing `*` wildcards into a case-insensitive
 * anchored regular expression.
 *
 * @param pattern - Pattern string such as `localhost:3000` or `*.local:3000`.
 * @returns Compiled RegExp.
 */
function compileWildcardPattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

/**
 * Extracts `host:port` (or `host`) from a browser origin string such as `http://localhost:3000`.
 *
 * @param raw - Origin or pattern string.
 * @returns Lowercased host[:port] string without scheme or trailing slashes.
 * @example
 * extractOriginHostPort("http://localhost:3002/"); // "localhost:3002"
 */
export function extractOriginHostPort(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
}

/**
 * Normalizes loopback hostnames (`127.0.0.1`, `[::1]`, `localhost`) to a single
 * canonical token so `localhost:3002` matches `127.0.0.1:3002` seamlessly.
 *
 * @param hostPort - Lowercased `host[:port]` string (without scheme).
 * @returns Canonicalized `host[:port]` string.
 */
function normalizeLoopbackHostPort(hostPort: string): string {
  return hostPort.replace(LOOPBACK_HOST_REGEX, "localhost");
}

/**
 * Matches a single normalized origin pattern against a browser origin.
 *
 * @param trimmedOrigin - Lowercased origin without trailing slash.
 * @param singlePattern - Single lowercased pattern without trailing slash.
 * @returns True when the origin matches the pattern.
 */
function matchesSinglePattern(trimmedOrigin: string, singlePattern: string): boolean {
  if (trimmedOrigin.length === 0 || singlePattern.length === 0) {
    return false;
  }

  const patternHasScheme = /^https?:\/\//.test(singlePattern);
  if (patternHasScheme) {
    if (compileWildcardPattern(singlePattern).test(trimmedOrigin)) {
      return true;
    }
    const originScheme = /^https?:\/\//.exec(trimmedOrigin)?.[0] ?? "";
    const patternScheme = /^https?:\/\//.exec(singlePattern)?.[0] ?? "";
    if (originScheme !== patternScheme) {
      return false;
    }
    const canonicalOrigin = normalizeLoopbackHostPort(extractOriginHostPort(trimmedOrigin));
    const canonicalPattern = normalizeLoopbackHostPort(extractOriginHostPort(singlePattern));
    return compileWildcardPattern(canonicalPattern).test(canonicalOrigin);
  }

  const originHostPort = extractOriginHostPort(trimmedOrigin);
  if (compileWildcardPattern(singlePattern).test(originHostPort)) {
    return true;
  }

  return compileWildcardPattern(normalizeLoopbackHostPort(singlePattern)).test(
    normalizeLoopbackHostPort(originHostPort),
  );
}

/**
 * Checks whether a browser page origin matches a root's configured origin pattern.
 * Supports full origins (`http://localhost:3000`), host:port (`localhost:3000`),
 * comma-separated patterns (`localhost:3000, localhost:5173`), `*` wildcards,
 * and treats `localhost`, `127.0.0.1`, and `[::1]` as equivalent loopback hosts.
 *
 * @param origin - Page origin sent by the Chrome extension.
 * @param pattern - Root's configured originPattern.
 * @returns True when the origin matches any pattern entry.
 * @example
 * matchesOriginPattern("http://127.0.0.1:3002", "localhost:3002"); // true
 */
export function matchesOriginPattern(origin: string, pattern: string): boolean {
  const trimmedOrigin = origin.trim().toLowerCase().replace(/\/+$/, "");
  if (trimmedOrigin.length === 0) {
    return false;
  }

  const patterns = pattern
    .split(",")
    .map((item) => item.trim().toLowerCase().replace(/\/+$/, ""))
    .filter((item) => item.length > 0);

  return patterns.some((single) => matchesSinglePattern(trimmedOrigin, single));
}

/**
 * Attempts to resolve a relative or absolute path within a specific subset of roots.
 *
 * @param cleanedPath - Normalized incoming file path.
 * @param roots - Candidate roots to search.
 * @returns RouteResult indicating a single match, ambiguity, or security/not-found error.
 */
function resolveWithinRoots(
  cleanedPath: string,
  roots: readonly ResolvedProjectRoot[],
): RouteResult {
  if (isAbsolute(cleanedPath)) {
    const containingRoots = roots.filter((root) =>
      isPathInsideRoot(cleanedPath, root.absolutePath),
    );
    if (containingRoots.length === 0) {
      return {
        outcome: RouteOutcome.Error,
        code: ErrorCode.OutsideRoot,
        message: `Path is outside allowed project roots: ${cleanedPath}`,
      };
    }

    if (!existsSync(cleanedPath)) {
      return {
        outcome: RouteOutcome.Error,
        code: ErrorCode.FileNotFound,
        message: `File not found: ${cleanedPath}`,
      };
    }

    // Prefer the most specific root when one root is nested inside another.
    const sorted = [...containingRoots].sort(
      (a, b) => b.absolutePath.length - a.absolutePath.length,
    );
    return {
      outcome: RouteOutcome.Resolved,
      filePath: canonicalizeExisting(cleanedPath),
      root: sorted[0],
    };
  }

  const candidates: RouteCandidate[] = [];
  let sawEscapeAttempt = false;

  for (const root of roots) {
    const candidatePath = resolve(root.absolutePath, cleanedPath);
    if (!isPathInsideRoot(candidatePath, root.absolutePath)) {
      sawEscapeAttempt = true;
      continue;
    }
    if (existsSync(candidatePath)) {
      candidates.push({
        filePath: canonicalizeExisting(candidatePath),
        root,
      });
    }
  }

  if (candidates.length === 1) {
    return {
      outcome: RouteOutcome.Resolved,
      filePath: candidates[0].filePath,
      root: candidates[0].root,
    };
  }

  if (candidates.length > 1) {
    return {
      outcome: RouteOutcome.Ambiguous,
      candidates,
    };
  }

  if (sawEscapeAttempt) {
    return {
      outcome: RouteOutcome.Error,
      code: ErrorCode.OutsideRoot,
      message: `Relative path escapes project root: ${cleanedPath}`,
    };
  }

  return {
    outcome: RouteOutcome.Error,
    code: ErrorCode.FileNotFound,
    message: `File not found in configured project roots: ${cleanedPath}`,
  };
}

/**
 * Routes a reveal request to the right project root using the ordered rules:
 * 1. Match browser page `origin` (host:port) against configured root `originPattern`.
 * 2. When `origin` is known and no pattern matched, prefer unpinned roots
 *    (roots without an `originPattern`) before falling back to roots pinned to other ports.
 * 3. Absolute file path contained in an active root, or relative path in a unique root.
 * 4. Multiple matches return `RouteOutcome.Ambiguous` for caller disambiguation.
 *
 * @param requestedPath - File path sent from the browser extension.
 * @param origin - Optional page origin (e.g. `http://localhost:3000`).
 * @param roots - Active resolved project roots.
 * @returns RouteResult describing the matched file, ambiguity, or error.
 * @example
 * routeRevealRequest("src/App.tsx", "http://localhost:3000", roots);
 */
export function routeRevealRequest(
  requestedPath: string,
  origin: string | undefined,
  roots: readonly ResolvedProjectRoot[],
): RouteResult {
  const activeRoots = roots.filter((root) => root.enabled);
  if (activeRoots.length === 0) {
    return {
      outcome: RouteOutcome.Error,
      code: ErrorCode.OutsideRoot,
      message: "No enabled project roots are configured",
    };
  }

  const cleanedPath = requestedPath.trim().replace(/^file:\/\//i, "");
  if (cleanedPath.length === 0) {
    return {
      outcome: RouteOutcome.Error,
      code: ErrorCode.InvalidMessage,
      message: "Requested file path is empty",
    };
  }

  const hasOrigin = origin !== undefined && origin.trim().length > 0;

  // Rule 1: Explicit host:port origin pattern match takes highest precedence.
  if (hasOrigin) {
    const originMatched = activeRoots.filter(
      (root) =>
        root.originPattern !== undefined && matchesOriginPattern(origin, root.originPattern),
    );
    if (originMatched.length > 0) {
      return resolveWithinRoots(cleanedPath, originMatched);
    }

    // Rule 2: If no pattern matched this origin, prefer unpinned roots so roots
    // explicitly bound to other ports (e.g. localhost:3002) do not cause ambiguity.
    const unpinnedRoots = activeRoots.filter((root) => !root.originPattern);
    if (unpinnedRoots.length > 0 && !isAbsolute(cleanedPath)) {
      const unpinnedResult = resolveWithinRoots(cleanedPath, unpinnedRoots);
      if (
        unpinnedResult.outcome === RouteOutcome.Resolved ||
        unpinnedResult.outcome === RouteOutcome.Ambiguous
      ) {
        return unpinnedResult;
      }
    }
  }

  // Rules 3 and 4: Absolute containment or relative lookup across all active roots.
  return resolveWithinRoots(cleanedPath, activeRoots);
}
