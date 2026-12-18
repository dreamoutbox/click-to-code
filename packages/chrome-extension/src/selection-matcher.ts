import type { SourceLocation } from "@click-to-code/protocol";

/**
 * Viewport-relative rectangle (matching `getBoundingClientRect()`).
 */
export interface ViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const IGNORED_TAGS = new Set(["HTML", "BODY", "SCRIPT", "STYLE", "NOSCRIPT", "HEAD", "META", "LINK"]);
const MIN_CONTAINMENT_RATIO = 0.5;
const MAX_LOCATIONS_PER_COMMENT = 6;

/**
 * Computes the overlapping area between two viewport rectangles.
 *
 * @param a - First rectangle.
 * @param b - Second rectangle.
 * @returns Intersection area in square pixels (0 when disjoint).
 */
function intersectionArea(a: ViewportRect, b: ViewportRect): number {
  const xOverlap = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

/**
 * Checks whether `inner` sits completely inside `outer` within the same file.
 *
 * @param inner - Potentially redundant child source range.
 * @param outer - Potentially enclosing parent source range.
 * @returns True when `outer` strictly or equally covers `inner`.
 */
function isRangeContainedIn(inner: SourceLocation, outer: SourceLocation): boolean {
  if (inner.file !== outer.file) {
    return false;
  }
  const innerEnd = inner.endLine ?? inner.line;
  const outerEnd = outer.endLine ?? outer.line;
  return outer.line <= inner.line && outerEnd >= innerEnd;
}

/**
 * Deduplicates resolved source locations and removes child ranges already
 * covered by a broader selected parent range in the same file.
 *
 * @param locations - Raw resolved source locations.
 * @returns Cleaned, deduplicated array capped at `MAX_LOCATIONS_PER_COMMENT`.
 * @example
 * deduplicateLocations([
 *   { file: "src/Card.tsx", line: 7, endLine: 20 },
 *   { file: "src/Card.tsx", line: 15, endLine: 15 }
 * ]);
 */
export function deduplicateLocations(locations: readonly SourceLocation[]): SourceLocation[] {
  const unique: SourceLocation[] = [];
  const seenKeys = new Set<string>();

  for (const loc of locations) {
    const key = `${loc.file}:${loc.line}:${loc.column ?? ""}-${loc.endLine ?? ""}:${loc.endColumn ?? ""}`;
    if (seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    unique.push(loc);
  }

  const pruned = unique.filter((candidate, index) => {
    for (let i = 0; i < unique.length; i += 1) {
      if (i !== index && isRangeContainedIn(candidate, unique[i])) {
        return false;
      }
    }
    return true;
  });

  return pruned.slice(0, MAX_LOCATIONS_PER_COMMENT);
}

/**
 * Collects top-level DOM elements covered by a dragged viewport selection
 * rectangle (pruning descendants whose ancestor is already selected), falling
 * back to the deepest element at the rectangle's center point.
 *
 * @param dragRect - Dragged selection box in viewport coordinates.
 * @param doc - Target document (defaults to global `document`).
 * @returns Deduplicated array of matched DOM Elements.
 */
export function collectElementsInRect(
  dragRect: ViewportRect,
  doc: Document = document,
): Element[] {
  const matched: Element[] = [];
  const root = doc.body ?? doc.documentElement;

  if (root && dragRect.width >= 4 && dragRect.height >= 4) {
    const allElements = root.querySelectorAll("*");
    for (const element of allElements) {
      if (IGNORED_TAGS.has(element.tagName)) {
        continue;
      }
      if (element.closest('[data-click-to-code-ui="true"]') !== null) {
        continue;
      }

      const rect = element.getBoundingClientRect();
      const elementArea = rect.width * rect.height;
      if (elementArea <= 0) {
        continue;
      }

      const overlap = intersectionArea(
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        dragRect,
      );
      if (overlap / elementArea < MIN_CONTAINMENT_RATIO) {
        continue;
      }

      matched.push(element);
    }
  }

  if (matched.length > 0) {
    // Keep outermost matched elements so dragging over a <form> captures <form> without duplicating its children.
    return matched.filter(
      (candidate) => !matched.some((other) => other !== candidate && other.contains(candidate)),
    );
  }

  const centerX = dragRect.left + dragRect.width / 2;
  const centerY = dragRect.top + dragRect.height / 2;
  if (typeof doc.elementsFromPoint === "function") {
    const stack = doc.elementsFromPoint(centerX, centerY);
    for (const element of stack) {
      if (IGNORED_TAGS.has(element.tagName)) {
        continue;
      }
      if (element.closest('[data-click-to-code-ui="true"]') !== null) {
        continue;
      }
      return [element];
    }
  }

  return [];
}

/**
 * Collects deduplicated SourceLocations for page elements covered by a dragged
 * viewport selection rectangle, falling back to the element at the center point.
 *
 * @param dragRect - Dragged selection box in viewport coordinates.
 * @param resolveElement - Source resolver function (e.g. MAIN-world bridge).
 * @param doc - Target document (defaults to global `document`).
 * @returns Deduplicated array of matched SourceLocations.
 */
export function collectLocationsInRect(
  dragRect: ViewportRect,
  resolveElement: (element: Element) => SourceLocation | null,
  doc: Document = document,
): SourceLocation[] {
  const matchedElements = collectElementsInRect(dragRect, doc);
  const locations: SourceLocation[] = [];

  for (const element of matchedElements) {
    const location = resolveElement(element);
    if (location !== null) {
      locations.push(location);
    }
  }

  return deduplicateLocations(locations);
}
