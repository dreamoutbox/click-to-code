import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { detectOriginPatternForDir } from "./port-detector.js";

/**
 * A frontend project directory discovered by scanning for `package.json`.
 */
export interface DiscoveredFrontendProject {
  name: string;
  absolutePath: string;
  originPattern?: string;
}

const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  "out",
  "build",
  ".git",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".chrome-profile",
  "release",
  "coverage",
  "post-mortem",
]);

const MAX_SCAN_DEPTH = 4;

const FRONTEND_FRAMEWORK_DEPS = new Set([
  "next",
  "nuxt",
  "astro",
  "react-scripts",
  "@angular/core",
  "@sveltejs/kit",
  "@remix-run/react",
  "gatsby",
  "parcel",
  "webpack-dev-server",
  "@builder.io/qwik",
  "solid-start",
]);

const FRONTEND_SCRIPT_REGEX =
  /\b(?:vite|next\s+dev|nuxt\s+dev|astro\s+dev|ng\s+serve|react-scripts\s+start|webpack\s+serve|parcel|remix\s+vite:dev|svelte-kit|http-server|serve)\b/;

interface PackageJsonShape {
  name?: unknown;
  workspaces?: unknown;
  engines?: Record<string, unknown>;
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

function isChromeExtensionDir(dir: string): boolean {
  const candidates = [join(dir, "public", "manifest.json"), join(dir, "manifest.json")];
  for (const manifestPath of candidates) {
    if (!existsSync(manifestPath)) {
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as {
        manifest_version?: unknown;
      };
      if (typeof parsed.manifest_version === "number") {
        return true;
      }
    } catch {
      continue;
    }
  }
  return false;
}

/**
 * Determines whether a directory containing `package.json` represents a
 * runnable frontend web application rather than a library, monorepo root,
 * or browser/editor extension.
 *
 * @param dir - Candidate directory containing `package.json`.
 * @param pkg - Parsed `package.json` object.
 * @returns True when the directory should be registered as a frontend root.
 */
export function isFrontendProject(dir: string, pkg: PackageJsonShape): boolean {
  // Exclude VS Code extensions and Chrome extensions.
  if (pkg.engines && typeof pkg.engines.vscode === "string") {
    return false;
  }
  if (isChromeExtensionDir(dir)) {
    return false;
  }

  // Exclude monorepo workspace roots unless they also directly serve an index.html app.
  const isWorkspaceRoot =
    pkg.workspaces !== undefined || existsSync(join(dir, "pnpm-workspace.yaml"));
  const hasIndexHtml = existsSync(join(dir, "index.html"));
  if (isWorkspaceRoot && !hasIndexHtml) {
    return false;
  }

  if (hasIndexHtml) {
    return true;
  }

  const allDeps = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
  const hasFrameworkDep = Array.from(FRONTEND_FRAMEWORK_DEPS).some((dep) => allDeps.has(dep));
  if (!hasFrameworkDep) {
    return false;
  }

  const scripts = Object.values(pkg.scripts ?? {}).filter(
    (value): value is string => typeof value === "string",
  );
  return scripts.some((command) => FRONTEND_SCRIPT_REGEX.test(command));
}

/**
 * Recursively scans the given workspace directories for `package.json` files
 * belonging to frontend web applications and detects each project's dev port.
 *
 * @param workspaceFolders - Workspace root directories to search.
 * @returns Sorted list of discovered frontend projects.
 * @example
 * discoverFrontendProjects(["/workspace"]);
 */
export function discoverFrontendProjects(
  workspaceFolders: readonly string[],
): DiscoveredFrontendProject[] {
  const discovered: DiscoveredFrontendProject[] = [];
  const seenPaths = new Set<string>();

  const scanDir = (dir: string, depth: number): void => {
    const absDir = resolve(dir);
    if (seenPaths.has(absDir)) {
      return;
    }

    const pkgPath = join(absDir, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as PackageJsonShape;
        if (isFrontendProject(absDir, pkg)) {
          seenPaths.add(absDir);
          discovered.push({
            name: basename(absDir) || absDir,
            absolutePath: absDir,
            originPattern: detectOriginPatternForDir(absDir),
          });
        }
      } catch {
        // Skip unreadable or malformed package.json files.
      }
    }

    if (depth >= MAX_SCAN_DEPTH) {
      return;
    }

    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) {
        continue;
      }
      scanDir(join(absDir, entry.name), depth + 1);
    }
  };

  for (const folder of workspaceFolders) {
    scanDir(folder, 0);
  }

  discovered.sort((a, b) => a.absolutePath.localeCompare(b.absolutePath));
  return discovered;
}
