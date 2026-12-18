import { PROTOCOL_VERSION } from "@click-to-code/protocol";

/**
 * Returns the protocol version bundled into the Chrome extension.
 *
 * @returns Numeric protocol version.
 * @example
 * getExtensionProtocolVersion(); // 1
 */
export function getExtensionProtocolVersion(): number {
  return PROTOCOL_VERSION;
}
