import type { ElementFingerprint, SourceLocation } from "@click-to-code/protocol";

/**
 * Document-relative bounding rectangle (scroll-adjusted) for a saved comment box.
 */
export interface CommentRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * In-page saved comment annotation anchored to a dragged region and its
 * resolved source code locations (or DOM fingerprints for zero-plugin search).
 */
export interface PageComment {
  id: string;
  text: string;
  rect: CommentRect;
  locations: SourceLocation[];
  elements?: ElementFingerprint[];
}
