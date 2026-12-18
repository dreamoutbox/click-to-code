import type { SourceLocation } from "@click-to-code/protocol";

/**
 * Strategy interface for mapping a live DOM element back to its source location.
 */
export interface SourceResolver {
  readonly name: string;
  resolve(element: Element): SourceLocation | null;
}
