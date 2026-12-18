import ts from "typescript";
import { applyInsertions, type TextInsertion } from "./text-edit.js";

/**
 * Checks whether a JSX tag name represents an intrinsic DOM element (lowercase)
 * rather than a React component or member expression.
 *
 * @param tagName - TypeScript AST node for the JSX tag name.
 * @returns True when the tag is a lowercase HTML/SVG element.
 */
function isIntrinsicTag(tagName: ts.JsxTagNameExpression): boolean {
  if (!ts.isIdentifier(tagName)) {
    return false;
  }
  const text = tagName.text;
  return text.length > 0 && text[0] >= "a" && text[0] <= "z";
}

/**
 * Checks whether a JSX opening tag already specifies the target attribute.
 *
 * @param attributes - JSX attributes AST list.
 * @param attributeName - Attribute name to search for (e.g. `data-source`).
 * @returns True if the attribute already exists.
 */
function hasJsxAttribute(attributes: ts.JsxAttributes, attributeName: string): boolean {
  for (const prop of attributes.properties) {
    if (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name) && prop.name.text === attributeName) {
      return true;
    }
  }
  return false;
}

/**
 * Injects `data-source="<relativePath>:<startLine>:<startCol>-<endLine>:<endCol>"`
 * onto intrinsic JSX elements in a `.tsx` or `.jsx` source string so clicking
 * an element highlights its full opening-to-closing block in VS Code.
 *
 * @param code - Original JSX/TSX source code.
 * @param displayPath - Relative path recorded inside the attribute value.
 * @param isTsx - True for `.tsx`, false for `.jsx`.
 * @param attributeName - Attribute name to inject (default `data-source`).
 * @returns Transformed source string, or null when no edits were needed.
 * @example
 * transformJsxSource("export const A = () => <button>Hi</button>;", "src/A.tsx", true);
 */
export function transformJsxSource(
  code: string,
  displayPath: string,
  isTsx: boolean,
  attributeName = "data-source",
): string | null {
  const scriptKind = isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.JSX;
  const sourceFile = ts.createSourceFile(displayPath, code, ts.ScriptTarget.Latest, true, scriptKind);
  const insertions: TextInsertion[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (isIntrinsicTag(node.tagName) && !hasJsxAttribute(node.attributes, attributeName)) {
        // Use the enclosing JsxElement so opening-to-closing multiline blocks are highlighted in full.
        const spanNode =
          ts.isJsxOpeningElement(node) && ts.isJsxElement(node.parent) ? node.parent : node;
        const startPos = spanNode.getStart(sourceFile);
        const endPos = spanNode.getEnd();
        const start = sourceFile.getLineAndCharacterOfPosition(startPos);
        const end = sourceFile.getLineAndCharacterOfPosition(endPos);
        const insertOffset = node.tagName.getEnd();

        insertions.push({
          offset: insertOffset,
          text: ` ${attributeName}="${displayPath}:${start.line + 1}:${start.character + 1}-${end.line + 1}:${end.character + 1}"`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  if (insertions.length === 0) {
    return null;
  }
  return applyInsertions(code, insertions);
}
