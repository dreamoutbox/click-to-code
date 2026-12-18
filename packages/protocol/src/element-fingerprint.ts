/**
 * Structural fingerprint captured from a live DOM element for zero-plugin
 * source search (e.g. vanilla HTML or frameworks without debug attributes).
 */
export interface ElementFingerprint {
  tag: string;
  id?: string;
  classes?: string[];
  text?: string;
  attributes?: Record<string, string>;
  pagePath?: string;
}
