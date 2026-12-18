import { MessageType } from "./message-type.js";

/**
 * Acknowledgement sent by the VS Code server after handling a reveal request.
 */
export interface AckMessage {
  type: MessageType.Ack;
  file?: string;
}
