import { basename, isAbsolute, resolve } from "node:path";

/**
 * User-configured project root entry stored in `clickToCode.roots`.
 */
export interface ProjectRoot {
  id: string;
  name: string;
  path: string;
  originPattern?: string;
  enabled: boolean;
}

/**
 * Project root entry paired with its resolved absolute filesystem path.
 */
export interface ResolvedProjectRoot extends ProjectRoot {
  absolutePath: string;
}

/**
 * Normalizes untrusted root objects read from VS Code settings.
 *
 * @param entries - Raw array read from `clickToCode.roots`.
 * @returns Sanitized array of ProjectRoot entries.
 */
export function normalizeProjectRoots(entries: unknown): ProjectRoot[] {
  if (!Array.isArray(entries)) {
    return [];
  }

  const normalized: ProjectRoot[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const raw = entries[index];
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const record = raw as Record<string, unknown>;
    const rawPath = typeof record.path === "string" ? record.path.trim() : "";
    if (rawPath.length === 0) {
      continue;
    }

    const rawName = typeof record.name === "string" ? record.name.trim() : "";
    const rawOrigin =
      typeof record.originPattern === "string" ? record.originPattern.trim() : "";
    const rawId = typeof record.id === "string" ? record.id.trim() : "";

    normalized.push({
      id: rawId.length > 0 ? rawId : `root-${index}-${rawPath}`,
      name: rawName.length > 0 ? rawName : basename(rawPath) || rawPath,
      path: rawPath,
      originPattern: rawOrigin.length > 0 ? rawOrigin : undefined,
      enabled: record.enabled !== false,
    });
  }

  return normalized;
}

/**
 * Resolves a project root's configured path (relative to workspace or absolute)
 * into an absolute filesystem directory.
 *
 * @param rootPath - Configured path such as `./frontend` or `/abs/path`.
 * @param workspaceBase - Primary open workspace folder path, if available.
 * @returns Absolute path string, or null when relative path has no workspace base.
 * @example
 * resolveRootAbsolutePath("./frontend", "/repo"); // "/repo/frontend"
 */
export function resolveRootAbsolutePath(
  rootPath: string,
  workspaceBase: string | undefined,
): string | null {
  const trimmed = rootPath.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (isAbsolute(trimmed)) {
    return resolve(trimmed);
  }
  if (!workspaceBase) {
    return null;
  }
  return resolve(workspaceBase, trimmed);
}

/**
 * Builds the active list of ResolvedProjectRoot items from configured roots,
 * falling back to open workspace folders when no custom roots are configured.
 *
 * @param configuredRoots - User-configured roots from settings.
 * @param workspaceFolders - Open VS Code workspace folder paths.
 * @returns Array of enabled resolved roots to use for routing.
 */
export function buildEffectiveRoots(
  configuredRoots: readonly ProjectRoot[],
  workspaceFolders: readonly string[],
): ResolvedProjectRoot[] {
  if (configuredRoots.length === 0) {
    return workspaceFolders.map((folderPath, index) => ({
      id: `workspace-${index}`,
      name: basename(folderPath) || folderPath,
      path: folderPath,
      enabled: true,
      absolutePath: resolve(folderPath),
    }));
  }

  const workspaceBase = workspaceFolders[0];
  const resolved: ResolvedProjectRoot[] = [];

  for (const root of configuredRoots) {
    if (!root.enabled) {
      continue;
    }
    const absolutePath = resolveRootAbsolutePath(root.path, workspaceBase);
    if (absolutePath === null) {
      continue;
    }
    resolved.push({
      ...root,
      absolutePath,
    });
  }

  return resolved;
}
