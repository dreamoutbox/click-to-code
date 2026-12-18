import { DataAttributeResolver } from "./data-attribute-resolver.js";
import { ReactFiberResolver } from "./react-fiber-resolver.js";
import type { ResolvedSource, SourceResolver } from "./source-resolver.js";
import { VueComponentResolver } from "./vue-component-resolver.js";

/**
 * Executes an ordered list of SourceResolvers and returns the first match.
 */
export class ResolverChain {
  private readonly resolvers: readonly SourceResolver[];

  constructor(resolvers: readonly SourceResolver[]) {
    this.resolvers = resolvers;
  }

  /**
   * Attempts each configured resolver in order for the target DOM element.
   *
   * @param element - Hovered or clicked DOM element.
   * @returns First resolved source location (with optional compiledUrl), or null.
   * @example
   * createDefaultResolverChain().resolve(buttonEl);
   */
  public resolve(element: Element): ResolvedSource | null {
    for (const resolver of this.resolvers) {
      const match = resolver.resolve(element);
      if (match !== null) {
        return match;
      }
    }
    return null;
  }
}

/**
 * Builds the default resolver chain ordered by precision:
 * 1. Explicit `data-source` attributes (exact file:line:col).
 * 2. React dev fiber `_debugSource`.
 * 3. Vue dev component `__file`.
 *
 * @returns Configured ResolverChain instance.
 */
export function createDefaultResolverChain(): ResolverChain {
  return new ResolverChain([
    new DataAttributeResolver(),
    new ReactFiberResolver(),
    new VueComponentResolver(),
  ]);
}
