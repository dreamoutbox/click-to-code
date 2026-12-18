import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { ErrorCode } from "@click-to-code/protocol";

/**
 * Outcome of resolving a requested file path against allowed root directories.
 */
export type PathResolutionResult =
  | { ok: true; filePath: string; rootPath: string }
  | { ok: false; code: ErrorCode; message: string };

/**
 * Canonicalizes an existing path so symlinks cannot bypass root containment checks.
 *
 * @param targetPath - Absolute filesystem path to canonicalize.
 * @returns Realpath when the path exists, otherwise the normalized resolved path.
 */
function canonicalize(targetPath: string): string {
  const normalized = resolve(targetPath);
  if (!existsSync(normalized)) {
    return normalized;
  }
  try {
    return realpathSync(normalized);
  } catch {
    return normalized;
  }
}

/**
 * Checks whether a target path stays strictly inside (or equal to) a root directory.
 *
 * @param targetPath - Candidate file path.
 * @param rootPath - Allowed root directory.
 * @returns True when targetPath does not traverse outside rootPath.
 * @example
 * isPathInsideRoot("/repo/src/App.tsx", "/repo"); // true
 */
export function isPathInsideRoot(targetPath: string, rootPath: string): boolean {
  const canonicalRoot = canonicalize(rootPath);
  const canonicalTarget = canonicalize(targetPath);
  const rel = relative(canonicalRoot, canonicalTarget);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * Strips leading relative prefixes and normalizes slashes from an incoming path.
 *
 * @param rawPath - Raw path string from a browser reveal message.
 * @returns Cleaned path string.
 */
function normalizeIncomingPath(rawPath: string): string {
  return rawPath.trim().replace(/^file:\/\//i, "");
}

/**
 * Resolves an absolute or relative file path against the provided workspace roots,
 * rejecting any path that escapes all roots or does not exist on disk.
 *
 * @param requestedPath - File path sent from the browser extension.
 * @param workspaceRoots - Allowed root directories on disk.
 * @returns Resolved file path and matching root, or a structured error.
 * @example
 * resolveWorkspaceFile("src/App.tsx", ["/workspace"]);
 */
export function resolveWorkspaceFile(
  requestedPath: string,
  workspaceRoots: readonly string[],
): PathResolutionResult {
  if (workspaceRoots.length === 0) {
    return {
      ok: false,
      code: ErrorCode.OutsideRoot,
      message: "No workspace roots are configured",
    };
  }

  const cleanedPath = normalizeIncomingPath(requestedPath);
  if (cleanedPath.length === 0) {
    return {
      ok: false,
      code: ErrorCode.InvalidMessage,
      message: "Requested file path is empty",
    };
  }

  if (isAbsolute(cleanedPath)) {
    for (const root of workspaceRoots) {
      if (isPathInsideRoot(cleanedPath, root)) {
        if (!existsSync(cleanedPath)) {
          return {
            ok: false,
            code: ErrorCode.FileNotFound,
            message: `File not found: ${cleanedPath}`,
          };
        }
        return { ok: true, filePath: canonicalize(cleanedPath), rootPath: resolve(root) };
      }
    }

    return {
      ok: false,
      code: ErrorCode.OutsideRoot,
      message: `Path is outside allowed workspace roots: ${cleanedPath}`,
    };
  }

  let matchedRootOutside = false;
  for (const root of workspaceRoots) {
    const candidate = resolve(root, cleanedPath);
    if (!isPathInsideRoot(candidate, root)) {
      matchedRootOutside = true;
      continue;
    }
    if (existsSync(candidate)) {
      return { ok: true, filePath: canonicalize(candidate), rootPath: resolve(root) };
    }
  }

  if (matchedRootOutside) {
    return {
      ok: false,
      code: ErrorCode.OutsideRoot,
      message: `Relative path escapes workspace root: ${cleanedPath}`,
    };
  }

  return {
    ok: false,
    code: ErrorCode.FileNotFound,
    message: `File not found in workspace roots: ${cleanedPath}`,
  };
}
