import type { ElementFingerprint } from "./element-fingerprint.js";
import { MessageType } from "./message-type.js";

/**
 * Fallback request sent when no explicit `data-source` or framework debug info
 * exists on the clicked element (e.g. plain vanilla HTML).
 */
export interface SearchElementMessage {
  type: MessageType.SearchElement;
  element: ElementFingerprint;
  origin?: string;
}
