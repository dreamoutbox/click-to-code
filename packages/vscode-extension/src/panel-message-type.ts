/**
 * Closed set of postMessage commands exchanged between the VS Code side panel
 * webview and the extension host.
 */
export enum PanelMessageType {
  Ready = "ready",
  StateUpdate = "stateUpdate",
  ApplyServer = "applyServer",
  StartServer = "startServer",
  StopServer = "stopServer",
  RegenerateToken = "regenerateToken",
  CopyToken = "copyToken",
}
