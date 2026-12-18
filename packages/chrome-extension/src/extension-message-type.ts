/**
 * Closed set of internal Chrome runtime message types exchanged between
 * popup, content script, and background service worker.
 */
export enum ExtensionMessageType {
  GetState = "getState",
  UpdateSettings = "updateSettings",
  Reconnect = "reconnect",
  TogglePicker = "togglePicker",
  OpenCommentMode = "openCommentMode",
  SetPickerActive = "setPickerActive",
  ElementPicked = "elementPicked",
  SearchElement = "searchElement",
  SaveComments = "saveComments",
  StateChanged = "stateChanged",
  ShowToast = "showToast",
}
