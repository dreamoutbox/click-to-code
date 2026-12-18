export type { AckMessage } from "./ack-message.js";
export type { CommentEntry } from "./comment-entry.js";
export type { ElementFingerprint } from "./element-fingerprint.js";
export { ErrorCode } from "./error-code.js";
export type { ErrorMessage } from "./error-message.js";
export type { PingMessage, PongMessage } from "./heartbeat-message.js";
export { MessageType } from "./message-type.js";
export {
  parseMessage,
  type ParseMessageResult,
  type ProtocolMessage,
} from "./parse-message.js";
export type { RevealMessage } from "./reveal-message.js";
export type { SaveCommentsMessage } from "./save-comments-message.js";
export type { SearchElementMessage } from "./search-element-message.js";
export {
  formatSourceLocation,
  isPositiveInteger,
  parseSourceLocation,
  type SourceLocation,
} from "./source-location.js";

/**
 * Numeric version of the wire protocol shared by both extensions.
 */
export const PROTOCOL_VERSION = 1;
