import type { SourceLocation } from "@click-to-code/protocol";

/**
 * Resolved source location optionally paired with the compiled script URL
 * (from React 19 `_debugStack`) so the caller can apply its inline source map.
 */
export interface ResolvedSource extends SourceLocation {
  compiledUrl?: string;
}

/**
 * Strategy interface for mapping a live DOM element back to its source location.
 */
export interface SourceResolver {
  readonly name: string;
  resolve(element: Element): ResolvedSource | null;
}
