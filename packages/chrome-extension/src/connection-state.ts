/**
 * Connection lifecycle states for the Chrome extension's WebSocket client.
 */
export enum ConnectionState {
  Disconnected = "disconnected",
  Connecting = "connecting",
  Connected = "connected",
  Error = "error",
}
