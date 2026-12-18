import { MessageType } from "./message-type.js";

/**
 * Lightweight heartbeat messages used to keep MV3 WebSocket connections alive.
 */
export interface PingMessage {
  type: MessageType.Ping;
}

export interface PongMessage {
  type: MessageType.Pong;
}
