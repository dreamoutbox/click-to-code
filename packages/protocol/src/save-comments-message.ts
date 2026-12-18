import type { CommentEntry } from "./comment-entry.js";
import { MessageType } from "./message-type.js";

/**
 * Request sent from the browser extension to save annotated web comments
 * into the VS Code side panel (and optionally forward them to AI chat).
 */
export interface SaveCommentsMessage {
  type: MessageType.SaveComments;
  comments: CommentEntry[];
  origin?: string;
  pageUrl?: string;
}
