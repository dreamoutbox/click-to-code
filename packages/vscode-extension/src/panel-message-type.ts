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
  AddRoot = "addRoot",
  RemoveRoot = "removeRoot",
  UpdateRoot = "updateRoot",
  ToggleRoot = "toggleRoot",
  DiscoverProjects = "discoverProjects",
  UpdateAutoDiscover = "updateAutoDiscover",
  UpdateAiChat = "updateAiChat",
  SearchCommands = "searchCommands",
  CommandSuggestions = "commandSuggestions",
  UpdateCommentsText = "updateCommentsText",
  UpdateAutoSendComments = "updateAutoSendComments",
  SendCommentsToChat = "sendCommentsToChat",
  CopyComments = "copyComments",
  ClearComments = "clearComments",
}
