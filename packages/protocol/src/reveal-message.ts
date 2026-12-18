import { MessageType } from "./message-type.js";

/**
 * Request sent from the browser extension to reveal and highlight a code range.
 */
export interface RevealMessage {
  type: MessageType.Reveal;
  file: string;
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  origin?: string;
}
