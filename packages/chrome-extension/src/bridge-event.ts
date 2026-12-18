/**
 * CustomEvent names and temporary DOM attribute used to bridge the isolated
 * Chrome content script with the page's MAIN world resolver script.
 */
export enum BridgeEvent {
  ResolveRequest = "click-to-code:resolve-request",
  ResolveResponse = "click-to-code:resolve-response",
}

export const PROBE_ATTRIBUTE = "data-c2c-probe";
