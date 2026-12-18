/**
 * Closed set of WebSocket message types exchanged between the Chrome extension
 * and the VS Code extension.
 */
export enum MessageType {
  Reveal = "reveal",
  SaveComments = "saveComments",
  Ack = "ack",
  Error = "error",
  Ping = "ping",
  Pong = "pong",
}
