import type { ElementFingerprint } from "./element-fingerprint.js";
import type { SourceLocation } from "./source-location.js";

/**
 * A single user annotation attached to one or more resolved source locations
 * (or DOM element fingerprints for zero-plugin fallback search in VS Code).
 */
export interface CommentEntry {
  id: string;
  text: string;
  locations: SourceLocation[];
  elements?: ElementFingerprint[];
}
