import { PROTOCOL_VERSION } from "@click-to-code/protocol";

/**
 * Returns the protocol version bundled into the VS Code extension.
 *
 * @returns Numeric protocol version.
 * @example
 * getVscodeProtocolVersion(); // 1
 */
export function getVscodeProtocolVersion(): number {
  return PROTOCOL_VERSION;
}
