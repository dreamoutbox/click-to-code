import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { ErrorCode, type ElementFingerprint, type SourceLocation } from "@click-to-code/protocol";
import type { ResolvedProjectRoot } from "./project-root.js";
import { matchesOriginPattern } from "./root-router.js";

/**
 * Result of searching workspace roots for an element matching a DOM fingerprint.
 */
export type ElementSearchResult =
  | { ok: true; filePath: string; location: SourceLocation; root: ResolvedProjectRoot }
  | { ok: false; code: ErrorCode; message: string };

const SEARCHABLE_EXTENSIONS = new Set([".html", ".htm", ".tsx", ".jsx", ".vue", ".svelte"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  "out",
  "build",
  ".git",
  ".next",
  ".nuxt",
  ".chrome-profile",
  "release",
  "coverage",
]);
const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const MAX_FILES_PER_SEARCH = 250;
const MAX_FILE_SIZE_BYTES = 256 * 1024;

function offsetToLineColumn(source: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < offset && i < source.length; i += 1) {
    if (source.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: offset - lastNewline };
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function stripInnerTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ");
}

function findTagEnd(source: string, startOffset: number): number {
  let quote: string | null = null;
  for (let i = startOffset + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function findMatchingCloseEnd(source: string, tag: string, searchStart: number): number {
  let depth = 1;
  let cursor = searchStart;
  const openRegex = new RegExp(`^<${tag}(?=[\\s/>])`, "i");
  const closeRegex = new RegExp(`^</${tag}\\s*>`, "i");

  while (cursor < source.length && depth > 0) {
    const lt = source.indexOf("<", cursor);
    if (lt < 0) {
      break;
    }
    const slice = source.slice(lt);
    const closeMatch = closeRegex.exec(slice);
    if (closeMatch) {
      const endPos = lt + closeMatch[0].length;
      depth -= 1;
      if (depth === 0) {
        return endPos;
      }
      cursor = endPos;
      continue;
    }
    if (openRegex.test(slice)) {
      const endPos = findTagEnd(source, lt);
      if (endPos < 0) {
        break;
      }
      if (source[endPos - 1] !== "/") {
        depth += 1;
      }
      cursor = endPos + 1;
      continue;
    }
    cursor = lt + 1;
  }

  return searchStart;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasAttributeValue(tagChunk: string, attrName: string, expectedValue: string): boolean {
  const escapedAttr = escapeRegExp(attrName);
  const escapedVal = escapeRegExp(expectedValue);
  const regex = new RegExp(`\\b${escapedAttr}\\s*=\\s*["']${escapedVal}["']`, "i");
  return regex.test(tagChunk);
}

function extractClassTokens(tagChunk: string): Set<string> {
  const tokens = new Set<string>();
  const regex = /\b(?:class|className)\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null = regex.exec(tagChunk);
  while (match !== null) {
    for (const token of match[1].split(/\s+/)) {
      const trimmed = token.trim();
      if (trimmed.length > 0) {
        tokens.add(trimmed);
      }
    }
    match = regex.exec(tagChunk);
  }
  return tokens;
}

function fileMatchesPagePath(relPath: string, pagePath: string | undefined): boolean {
  if (!pagePath) {
    return false;
  }
  const normalizedRel = relPath.replace(/\\/g, "/").toLowerCase();
  const cleanPage = pagePath.trim().toLowerCase().replace(/^\/+/, "");
  if (cleanPage.length === 0) {
    return normalizedRel === "index.html" || normalizedRel.endsWith("/index.html");
  }
  return (
    normalizedRel === cleanPage ||
    normalizedRel === `${cleanPage}.html` ||
    normalizedRel === `${cleanPage}/index.html` ||
    normalizedRel.endsWith(`/${cleanPage}`)
  );
}

function collectSourceFiles(rootDir: string, limit: number): string[] {
  const results: string[] = [];
  const queue: string[] = [rootDir];

  while (queue.length > 0 && results.length < limit) {
    const dir = queue.shift()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (results.length >= limit) {
        break;
      }
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
          queue.push(join(dir, entry.name));
        }
        continue;
      }
      if (!entry.isFile()) {
        continue;
      }
      const ext = extname(entry.name).toLowerCase();
      if (!SEARCHABLE_EXTENSIONS.has(ext)) {
        continue;
      }
      const fullPath = join(dir, entry.name);
      try {
        if (statSync(fullPath).size <= MAX_FILE_SIZE_BYTES) {
          results.push(fullPath);
        }
      } catch {
        continue;
      }
    }
  }

  return results;
}

function selectTargetRoots(
  origin: string | undefined,
  roots: readonly ResolvedProjectRoot[],
): ResolvedProjectRoot[] {
  const enabled = roots.filter((root) => root.enabled);
  if (!origin || origin.trim().length === 0) {
    return enabled;
  }

  const matched = enabled.filter(
    (root) => root.originPattern !== undefined && matchesOriginPattern(origin, root.originPattern),
  );
  if (matched.length > 0) {
    return matched;
  }

  const unpinned = enabled.filter((root) => !root.originPattern);
  return unpinned.length > 0 ? unpinned : enabled;
}

/**
 * Searches configured project roots for a source element matching a live DOM
 * fingerprint (tag, id, classes, attributes, text, and pagePath). Enables
 * zero-plugin support for plain vanilla HTML and uninstrumented apps.
 *
 * @param element - DOM fingerprint captured by Chrome.
 * @param origin - Browser page origin for multi-root selection.
 * @param roots - Active resolved project roots.
 * @returns Highest-scoring matched file and full element range, or FileNotFound error.
 * @example
 * findElementInRoots({ tag: "button", id: "inc-btn", text: "Increment", pagePath: "/" }, "http://localhost:3003", roots);
 */
export function findElementInRoots(
  element: ElementFingerprint,
  origin: string | undefined,
  roots: readonly ResolvedProjectRoot[],
): ElementSearchResult {
  const targetRoots = selectTargetRoots(origin, roots);
  if (targetRoots.length === 0) {
    return {
      ok: false,
      code: ErrorCode.OutsideRoot,
      message: "No enabled project roots are configured",
    };
  }

  const tag = element.tag.trim().toLowerCase();
  const normalizedTargetText = element.text ? normalizeWhitespace(element.text) : "";
  const openTagRegex = new RegExp(`<${escapeRegExp(tag)}(?=[\\s/>])`, "gi");

  let best: {
    score: number;
    filePath: string;
    location: SourceLocation;
    root: ResolvedProjectRoot;
  } | null = null;

  for (const root of targetRoots) {
    const files = collectSourceFiles(root.absolutePath, MAX_FILES_PER_SEARCH);

    for (const filePath of files) {
      let content: string;
      try {
        content = readFileSync(filePath, "utf8");
      } catch {
        continue;
      }

      const relPath = relative(root.absolutePath, filePath);
      const pathBonus = fileMatchesPagePath(relPath, element.pagePath) ? 30 : 0;

      openTagRegex.lastIndex = 0;
      let match: RegExpExecArray | null = openTagRegex.exec(content);
      while (match !== null) {
        const startOffset = match.index;
        const tagEnd = findTagEnd(content, startOffset);
        if (tagEnd < 0) {
          break;
        }

        const tagChunk = content.slice(startOffset, tagEnd + 1);
        const isSelfClosing = content[tagEnd - 1] === "/" || VOID_TAGS.has(tag);
        const elementEnd = isSelfClosing
          ? tagEnd + 1
          : findMatchingCloseEnd(content, tag, tagEnd + 1);

        let score = 5 + pathBonus;

        if (element.id && hasAttributeValue(tagChunk, "id", element.id)) {
          score += 100;
        }

        if (element.attributes) {
          for (const [attrName, attrValue] of Object.entries(element.attributes)) {
            if (hasAttributeValue(tagChunk, attrName, attrValue)) {
              score += 40;
            }
          }
        }

        if (element.classes && element.classes.length > 0) {
          const sourceClasses = extractClassTokens(tagChunk);
          for (const cls of element.classes) {
            if (sourceClasses.has(cls)) {
              score += 15;
            }
          }
        }

        if (normalizedTargetText.length > 0 && !isSelfClosing) {
          const innerSlice = content.slice(tagEnd + 1, elementEnd);
          const stripped = normalizeWhitespace(stripInnerTags(innerSlice));
          if (stripped === normalizedTargetText) {
            score += 55;
          } else if (
            normalizedTargetText.length >= 3 &&
            stripped.includes(normalizedTargetText)
          ) {
            score += 25;
          }
        }

        // Require at least one signal beyond a bare tag name (or a matching pagePath + tag).
        const hasIdentitySignal = score > 5 + pathBonus || pathBonus > 0;
        if (hasIdentitySignal && (best === null || score > best.score)) {
          const start = offsetToLineColumn(content, startOffset);
          const end = offsetToLineColumn(content, elementEnd);
          best = {
            score,
            filePath,
            root,
            location: {
              file: filePath,
              line: start.line,
              column: start.column,
              endLine: end.line,
              endColumn: end.column,
            },
          };
        }

        openTagRegex.lastIndex = tagEnd + 1;
        match = openTagRegex.exec(content);
      }
    }
  }

  if (best === null) {
    return {
      ok: false,
      code: ErrorCode.FileNotFound,
      message: `No matching <${tag}> element found in configured project roots`,
    };
  }

  return {
    ok: true,
    filePath: best.filePath,
    location: best.location,
    root: best.root,
  };
}
