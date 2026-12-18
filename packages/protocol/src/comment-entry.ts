import type { SourceLocation } from "./source-location.js";

/**
 * A single user annotation attached to one or more resolved source locations.
 */
export interface CommentEntry {
  id: string;
  text: string;
  locations: SourceLocation[];
}
