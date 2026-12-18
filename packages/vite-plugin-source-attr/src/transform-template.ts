import { applyInsertions, offsetToLineColumn, type TextInsertion } from "./text-edit.js";

const SKIPPED_HTML_TAGS = new Set([
  "html",
  "head",
  "body",
  "meta",
  "link",
  "title",
  "style",
  "script",
  "template",
  "slot",
  "component",
  "transition",
  "transition-group",
  "transitiongroup",
  "keep-alive",
  "keepalive",
  "teleport",
  "suspense",
]);

const VOID_HTML_TAGS = new Set([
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

/**
 * Finds the end index of an HTML/Vue opening tag, skipping quoted attribute
 * values that may contain `>` characters.
 *
 * @param source - Full template or HTML source.
 * @param startOffset - Index of `<`.
 * @returns Index of closing `>`, or -1 if unterminated.
 */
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

/**
 * Finds the exclusive end offset of the matching closing tag (`</tagName>`)
 * starting after an opening tag, handling nested elements with the same tag name.
 *
 * @param fullSource - Full template or HTML file content.
 * @param tagName - Lowercase tag name to balance.
 * @param searchStart - Offset immediately after the opening tag's `>`.
 * @param sliceEnd - Exclusive end offset of the template block.
 * @returns Exclusive end offset right after the matching `</tagName>`, or `searchStart` if unclosed.
 */
function findMatchingCloseEnd(
  fullSource: string,
  tagName: string,
  searchStart: number,
  sliceEnd: number,
): number {
  let depth = 1;
  let cursor = searchStart;

  while (cursor < sliceEnd && depth > 0) {
    const lt = fullSource.indexOf("<", cursor);
    if (lt < 0 || lt >= sliceEnd) {
      break;
    }

    if (fullSource.startsWith("<!--", lt)) {
      const commentEnd = fullSource.indexOf("-->", lt + 4);
      cursor = commentEnd >= 0 ? commentEnd + 3 : sliceEnd;
      continue;
    }

    const closeMatch = /^<\/([a-z][a-z0-9-]*)\s*>/i.exec(fullSource.slice(lt, sliceEnd));
    if (closeMatch) {
      const closeEnd = lt + closeMatch[0].length;
      if (closeMatch[1].toLowerCase() === tagName) {
        depth -= 1;
        if (depth === 0) {
          return closeEnd;
        }
      }
      cursor = closeEnd;
      continue;
    }

    const openMatch = /^<([a-z][a-z0-9-]*)(?=[\s/>])/i.exec(fullSource.slice(lt, sliceEnd));
    if (openMatch) {
      const openEnd = findTagEnd(fullSource, lt);
      if (openEnd < 0 || openEnd >= sliceEnd) {
        break;
      }
      const isSelfClosing = fullSource[openEnd - 1] === "/";
      if (!isSelfClosing && openMatch[1].toLowerCase() === tagName) {
        depth += 1;
      }
      cursor = openEnd + 1;
      continue;
    }

    cursor = lt + 1;
  }

  return searchStart;
}

const SPA_MOUNT_ID_REGEX = /\bid\s*=\s*["'](?:root|app|__next|__nuxt)["']/i;

/**
 * Scans an HTML or Vue template slice and injects `data-source` ranges onto
 * elements using line/column positions in the full original file.
 *
 * @param fullSource - Entire `.html` or `.vue` file content.
 * @param sliceStart - Start offset within `fullSource` to scan.
 * @param sliceEnd - Exclusive end offset within `fullSource` to scan.
 * @param displayPath - Relative file path recorded in the attribute value.
 * @param attributeName - Attribute name to inject (default `data-source`).
 * @param skipSpaMountIds - Skip `#root`/`#app` SPA mount containers when transforming `index.html`.
 * @returns List of text insertions into `fullSource`.
 */
function collectTemplateInsertions(
  fullSource: string,
  sliceStart: number,
  sliceEnd: number,
  displayPath: string,
  attributeName: string,
  skipSpaMountIds: boolean,
): TextInsertion[] {
  const insertions: TextInsertion[] = [];
  const attrCheck = new RegExp(`\\b${attributeName}\\s*=`, "i");
  let index = sliceStart;

  while (index < sliceEnd) {
    const ltIndex = fullSource.indexOf("<", index);
    if (ltIndex < 0 || ltIndex >= sliceEnd) {
      break;
    }

    // Skip HTML comments.
    if (fullSource.startsWith("<!--", ltIndex)) {
      const commentEnd = fullSource.indexOf("-->", ltIndex + 4);
      index = commentEnd >= 0 ? commentEnd + 3 : sliceEnd;
      continue;
    }

    const nextChar = fullSource[ltIndex + 1];
    // Skip closing tags, declarations, and processing instructions.
    if (!nextChar || nextChar === "/" || nextChar === "!" || nextChar === "?") {
      index = ltIndex + 1;
      continue;
    }

    const tagMatch = /^<([a-z][a-z0-9-]*)(?=[\s/>])/i.exec(fullSource.slice(ltIndex, sliceEnd));
    if (!tagMatch) {
      index = ltIndex + 1;
      continue;
    }

    const rawTagName = tagMatch[1];
    const tagEnd = findTagEnd(fullSource, ltIndex);
    if (tagEnd < 0 || tagEnd >= sliceEnd) {
      break;
    }

    const lowerTag = rawTagName.toLowerCase();
    // Skip raw text content inside <script> or <style>.
    if (lowerTag === "script" || lowerTag === "style") {
      const closeTag = `</${lowerTag}`;
      const closePos = fullSource.toLowerCase().indexOf(closeTag, tagEnd + 1);
      index = closePos >= 0 ? closePos + closeTag.length : sliceEnd;
      continue;
    }

    const tagChunk = fullSource.slice(ltIndex, tagEnd + 1);
    const isSpaMountContainer = skipSpaMountIds && SPA_MOUNT_ID_REGEX.test(tagChunk);
    if (!SKIPPED_HTML_TAGS.has(lowerTag) && !isSpaMountContainer && !attrCheck.test(tagChunk)) {
      const isSelfClosing = fullSource[tagEnd - 1] === "/" || VOID_HTML_TAGS.has(lowerTag);
      const elementEndOffset = isSelfClosing
        ? tagEnd + 1
        : findMatchingCloseEnd(fullSource, lowerTag, tagEnd + 1, sliceEnd);
      const start = offsetToLineColumn(fullSource, ltIndex);
      const end = offsetToLineColumn(fullSource, elementEndOffset);

      insertions.push({
        offset: ltIndex + 1 + rawTagName.length,
        text: ` ${attributeName}="${displayPath}:${start.line}:${start.column}-${end.line}:${end.column}"`,
      });
    }

    index = tagEnd + 1;
  }

  return insertions;
}

/**
 * Injects `data-source` onto HTML elements inside a `.vue` SFC `<template>` block.
 *
 * @param code - Full `.vue` single-file component text.
 * @param displayPath - Relative path recorded in the attribute value.
 * @param attributeName - Attribute name to inject (default `data-source`).
 * @returns Transformed `.vue` source, or null if unchanged.
 */
export function transformVueTemplate(
  code: string,
  displayPath: string,
  attributeName = "data-source",
): string | null {
  const openMatch = /<template(?:\s[^>]*)?>/i.exec(code);
  if (!openMatch) {
    return null;
  }
  const contentStart = openMatch.index + openMatch[0].length;
  const closeIndex = code.toLowerCase().lastIndexOf("</template>");
  if (closeIndex <= contentStart) {
    return null;
  }

  const insertions = collectTemplateInsertions(
    code,
    contentStart,
    closeIndex,
    displayPath,
    attributeName,
    false,
  );
  if (insertions.length === 0) {
    return null;
  }
  return applyInsertions(code, insertions);
}

/**
 * Injects `data-source` onto HTML elements inside a plain `.html` document,
 * skipping SPA mount containers (`#root`, `#app`, `#__next`, `#__nuxt`).
 *
 * @param code - Full HTML file text.
 * @param displayPath - Relative path recorded in the attribute value.
 * @param attributeName - Attribute name to inject (default `data-source`).
 * @returns Transformed HTML source, or null if unchanged.
 */
export function transformHtmlSource(
  code: string,
  displayPath: string,
  attributeName = "data-source",
): string | null {
  const insertions = collectTemplateInsertions(
    code,
    0,
    code.length,
    displayPath,
    attributeName,
    true,
  );
  if (insertions.length === 0) {
    return null;
  }
  return applyInsertions(code, insertions);
}
