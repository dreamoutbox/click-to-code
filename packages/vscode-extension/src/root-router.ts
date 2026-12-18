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
 * Strips protocol and trailing slashes from an origin string when comparing
 * against host:port patterns.
 *
 * @param raw - Origin or pattern string.
 * @returns Lowercased normalized string.
 */
function stripScheme(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "");
}

/**
 * Checks whether a browser page origin matches a root's configured origin pattern.
 * Supports full origins (`http://localhost:3000`), host:port (`localhost:3000`),
 * and `*` wildcards (`*.dev.local:3000`).
 *
 * @param origin - Page origin sent by the Chrome extension.
 * @param pattern - Root's configured originPattern.
 * @returns True when the origin matches the pattern.
 * @example
 * matchesOriginPattern("http://localhost:3000", "localhost:3000"); // true
 */
export function matchesOriginPattern(origin: string, pattern: string): boolean {
  const trimmedOrigin = origin.trim().toLowerCase().replace(/\/+$/, "");
  const trimmedPattern = pattern.trim().toLowerCase().replace(/\/+$/, "");
  if (trimmedOrigin.length === 0 || trimmedPattern.length === 0) {
    return false;
  }

  const patternHasScheme = /^https?:\/\//.test(trimmedPattern);
  const target = patternHasScheme ? trimmedOrigin : stripScheme(trimmedOrigin);
  return compileWildcardPattern(trimmedPattern).test(target);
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
 * 1. Match browser page `origin` against configured root `originPattern`.
 * 2. Absolute file path contained in an active root.
 * 3. Relative path matching exactly one active root.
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

  // Rule 1: Origin pattern match takes precedence when origin is provided.
  if (origin !== undefined && origin.trim().length > 0) {
    const originMatched = activeRoots.filter(
      (root) =>
        root.originPattern !== undefined && matchesOriginPattern(origin, root.originPattern),
    );
    if (originMatched.length > 0) {
      return resolveWithinRoots(cleanedPath, originMatched);
    }
  }

  // Rules 2, 3, and 4: Absolute containment or relative lookup across all active roots.
  return resolveWithinRoots(cleanedPath, activeRoots);
}
