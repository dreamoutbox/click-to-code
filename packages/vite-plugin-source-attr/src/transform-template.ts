import { applyInsertions, offsetToLineColumn, type TextInsertion } from "./text-edit.js";

const SKIPPED_HTML_TAGS = new Set([
  "html",
  "head",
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
  "keep-alive",
  "teleport",
  "suspense",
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
 * Scans an HTML or Vue template slice and injects `data-source` onto lowercase
 * HTML elements using line/column positions in the full original file.
 *
 * @param fullSource - Entire `.html` or `.vue` file content.
 * @param sliceStart - Start offset within `fullSource` to scan.
 * @param sliceEnd - Exclusive end offset within `fullSource` to scan.
 * @param displayPath - Relative file path recorded in the attribute value.
 * @param attributeName - Attribute name to inject (default `data-source`).
 * @returns List of text insertions into `fullSource`.
 */
function collectTemplateInsertions(
  fullSource: string,
  sliceStart: number,
  sliceEnd: number,
  displayPath: string,
  attributeName: string,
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
    // Skip closing tags, declarations, and non-lowercase custom components.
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

    const isLowercaseIntrinsic = rawTagName[0] >= "a" && rawTagName[0] <= "z";
    const tagChunk = fullSource.slice(ltIndex, tagEnd + 1);
    if (
      isLowercaseIntrinsic &&
      !SKIPPED_HTML_TAGS.has(lowerTag) &&
      !attrCheck.test(tagChunk)
    ) {
      const { line, column } = offsetToLineColumn(fullSource, ltIndex);
      insertions.push({
        offset: ltIndex + 1 + rawTagName.length,
        text: ` ${attributeName}="${displayPath}:${line}:${column}"`,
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
  );
  if (insertions.length === 0) {
    return null;
  }
  return applyInsertions(code, insertions);
}

/**
 * Injects `data-source` onto HTML elements inside a plain `.html` document.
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
  const insertions = collectTemplateInsertions(code, 0, code.length, displayPath, attributeName);
  if (insertions.length === 0) {
    return null;
  }
  return applyInsertions(code, insertions);
}
