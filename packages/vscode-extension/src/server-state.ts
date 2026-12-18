/**
 * Runtime lifecycle states of the VS Code WebSocket server.
 */
export enum ServerState {
  Stopped = "stopped",
  Listening = "listening",
  Connected = "connected",
  Error = "error",
}
