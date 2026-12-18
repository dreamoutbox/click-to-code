import type { ElementFingerprint } from "@click-to-code/protocol";

const IDENTIFYING_ATTRIBUTES = [
  "data-testid",
  "name",
  "href",
  "placeholder",
  "aria-label",
  "type",
] as const;
const MAX_TEXT_LENGTH = 120;

/**
 * Extracts a compact structural fingerprint from a live DOM element so VS Code
 * can locate it in source files even without `data-source` or framework metadata
 * (e.g. plain vanilla HTML).
 *
 * @param element - Clicked DOM element.
 * @param pagePath - Current `window.location.pathname` (e.g. `/` or `/about.html`).
 * @returns Normalized ElementFingerprint object.
 * @example
 * captureElementFingerprint(buttonEl, "/index.html");
 */
export function captureElementFingerprint(
  element: Element,
  pagePath: string,
): ElementFingerprint {
  const fingerprint: ElementFingerprint = {
    tag: element.tagName.toLowerCase(),
  };

  if (element.id.trim().length > 0) {
    fingerprint.id = element.id.trim();
  }

  const classes = Array.from(element.classList).filter((cls) => cls.trim().length > 0);
  if (classes.length > 0) {
    fingerprint.classes = classes;
  }

  const rawText = (element.textContent ?? "").replace(/\s+/g, " ").trim();
  if (rawText.length > 0) {
    fingerprint.text = rawText.slice(0, MAX_TEXT_LENGTH);
  }

  const attrs: Record<string, string> = {};
  for (const attrName of IDENTIFYING_ATTRIBUTES) {
    const val = element.getAttribute(attrName);
    if (val && val.trim().length > 0) {
      attrs[attrName] = val.trim();
    }
  }
  if (Object.keys(attrs).length > 0) {
    fingerprint.attributes = attrs;
  }

  if (pagePath.trim().length > 0) {
    fingerprint.pagePath = pagePath.trim();
  }

  return fingerprint;
}
