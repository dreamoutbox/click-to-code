import { relative } from "node:path";
import type { Plugin, ResolvedConfig } from "vite";
import { transformJsxSource } from "./transform-jsx.js";
import { transformHtmlSource, transformVueTemplate } from "./transform-template.js";

/**
 * Configuration options for `sourceAttrPlugin`.
 */
export interface SourceAttrPluginOptions {
  /** HTML attribute name injected in dev mode. Defaults to `"data-source"`. */
  attributeName?: string;
  /** Base directory for computing relative file paths. Defaults to Vite's resolved root. */
  root?: string;
}

/**
 * Strips Vite query strings (e.g. `?vue&type=template`) from a module id.
 *
 * @param id - Raw Vite module identifier.
 * @returns Clean filesystem path.
 */
function stripQuery(id: string): string {
  const queryIndex = id.indexOf("?");
  return queryIndex >= 0 ? id.slice(0, queryIndex) : id;
}

/**
 * Computes a clean POSIX relative path from `root` to `filePath`.
 *
 * @param root - Project root directory.
 * @param filePath - Absolute file path.
 * @returns Forward-slash relative path string.
 */
function toDisplayPath(root: string, filePath: string): string {
  return relative(root, filePath).replace(/\\/g, "/");
}

/**
 * Vite plugin that injects `data-source="relative/path:line:col"` attributes
 * onto JSX, Vue template, and HTML elements during development only (`apply: "serve"`).
 * Production builds (`vite build`) are unaffected.
 *
 * @param options - Optional attribute name and root override.
 * @returns Vite Plugin instance.
 * @example
 * export default defineConfig({
 *   plugins: [sourceAttrPlugin(), react()],
 * });
 */
export function sourceAttrPlugin(options: SourceAttrPluginOptions = {}): Plugin {
  const attributeName = options.attributeName ?? "data-source";
  let projectRoot = options.root ?? process.cwd();

  return {
    name: "click-to-code:source-attr",
    apply: "serve",
    enforce: "pre",

    configResolved(config: ResolvedConfig) {
      if (!options.root) {
        projectRoot = config.root;
      }
    },

    transform(code: string, id: string) {
      if (id.includes("node_modules")) {
        return null;
      }

      // Skip Vue virtual sub-requests; transform only the raw SFC source once.
      if (id.includes("?vue")) {
        return null;
      }

      const filePath = stripQuery(id);
      const displayPath = toDisplayPath(projectRoot, filePath);

      if (filePath.endsWith(".tsx")) {
        const result = transformJsxSource(code, displayPath, true, attributeName);
        return result !== null ? { code: result, map: null } : null;
      }

      if (filePath.endsWith(".jsx")) {
        const result = transformJsxSource(code, displayPath, false, attributeName);
        return result !== null ? { code: result, map: null } : null;
      }

      if (filePath.endsWith(".vue")) {
        const result = transformVueTemplate(code, displayPath, attributeName);
        return result !== null ? { code: result, map: null } : null;
      }

      return null;
    },

    transformIndexHtml: {
      // Run before Vite injects /@vite/client so line numbers match the real index.html file.
      order: "pre",
      handler(html: string, ctx) {
        const displayPath = ctx.filename ? toDisplayPath(projectRoot, ctx.filename) : "index.html";
        return transformHtmlSource(html, displayPath, attributeName) ?? html;
      },
    },
  };
}

export { transformJsxSource } from "./transform-jsx.js";
export { transformHtmlSource, transformVueTemplate } from "./transform-template.js";
