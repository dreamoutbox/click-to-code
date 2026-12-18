import { ErrorCode } from "./error-code.js";
import { MessageType } from "./message-type.js";

/**
 * Error payload sent by the VS Code server when a request cannot be fulfilled.
 */
export interface ErrorMessage {
  type: MessageType.Error;
  code: ErrorCode;
  message: string;
}
