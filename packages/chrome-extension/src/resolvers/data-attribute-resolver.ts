import { parseSourceLocation, type SourceLocation } from "@click-to-code/protocol";
import type { SourceResolver } from "./source-resolver.js";

const SOURCE_ATTR_NAME = "data-source";

/**
 * Resolves source locations from `data-source="path:line[:col]"` attributes
 * injected by build plugins or added manually, walking up ancestor elements.
 */
export class DataAttributeResolver implements SourceResolver {
  public readonly name = "data-source";

  /**
   * Walks up from `element` until a valid `data-source` attribute is found.
   *
   * @param element - Starting DOM element.
   * @returns Parsed SourceLocation, or null if none is found.
   */
  public resolve(element: Element): SourceLocation | null {
    let current: Element | null = element;
    while (current !== null) {
      const raw = current.getAttribute(SOURCE_ATTR_NAME);
      if (raw) {
        const parsed = parseSourceLocation(raw);
        if (parsed !== null) {
          return parsed;
        }
      }
      current = current.parentElement;
    }
    return null;
  }
}
