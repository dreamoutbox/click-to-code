import { randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const MIN_PORT = 1;
const MAX_PORT = 65535;
const TOKEN_BYTE_LENGTH = 24;
const HOSTNAME_REGEX =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

/**
 * Validation result for server network configuration.
 */
export type ServerConfigValidation = { ok: true } | { ok: false; error: string };

/**
 * Checks whether the given host refers exclusively to a loopback interface.
 *
 * @param host - Hostname or IP address string.
 * @returns True for localhost, 127.0.0.0/8, and IPv6 ::1.
 * @example
 * isLoopbackHost("127.0.0.1"); // true
 * isLoopbackHost("0.0.0.0"); // false
 */
export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (normalized === "localhost" || normalized === "::1" || normalized === "[::1]") {
    return true;
  }
  if (isIP(normalized) === 4) {
    return normalized.startsWith("127.");
  }
  return false;
}

/**
 * Validates a bind host string (IPv4, IPv6, or hostname).
 *
 * @param host - Candidate bind host string.
 * @returns Error message if invalid, otherwise null.
 * @example
 * validateHost("0.0.0.0"); // null
 * validateHost("999.999.999.999"); // error string
 */
export function validateHost(host: string): string | null {
  const trimmed = host.trim();
  if (trimmed.length === 0) {
    return "Host address cannot be empty";
  }

  // Strip optional brackets around IPv6 addresses.
  const unwrapped =
    trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;

  if (isIP(unwrapped) !== 0) {
    return null;
  }

  // Reject malformed numeric dotted quads (e.g. 999.1.1.1) that would match hostname regex.
  if (/^\d+(?:\.\d+)+$/.test(unwrapped)) {
    return `Invalid IPv4 address: ${trimmed}`;
  }

  if (HOSTNAME_REGEX.test(unwrapped)) {
    return null;
  }

  return `Invalid host address: ${trimmed}`;
}

/**
 * Validates a TCP port number.
 *
 * @param port - Candidate TCP port.
 * @returns Error message if invalid, otherwise null.
 * @example
 * validatePort(9123); // null
 * validatePort(70000); // error string
 */
export function validatePort(port: number): string | null {
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return `Port must be an integer between ${MIN_PORT} and ${MAX_PORT}`;
  }
  return null;
}

/**
 * Validates host, port, and token rules together. Requires a non-empty token
 * whenever the host is not a loopback address.
 *
 * @param host - Bind address.
 * @param port - TCP port.
 * @param token - Shared secret token.
 * @returns Validation result indicating success or error reason.
 */
export function validateServerConfig(
  host: string,
  port: number,
  token: string,
): ServerConfigValidation {
  const hostError = validateHost(host);
  if (hostError !== null) {
    return { ok: false, error: hostError };
  }

  const portError = validatePort(port);
  if (portError !== null) {
    return { ok: false, error: portError };
  }

  if (!isLoopbackHost(host) && token.trim().length === 0) {
    return {
      ok: false,
      error: "A shared token is required when listening on a non-loopback address",
    };
  }

  return { ok: true };
}

/**
 * Generates a cryptographically random hex token for WebSocket authentication.
 *
 * @returns 48-character hex token string.
 */
export function generateAuthToken(): string {
  return randomBytes(TOKEN_BYTE_LENGTH).toString("hex");
}

/**
 * Compares a client-supplied token against the expected token in constant time.
 *
 * @param provided - Token supplied by the WebSocket client.
 * @param expected - Configured server token.
 * @returns True when both tokens are non-empty and identical.
 */
export function tokensMatch(provided: string | undefined, expected: string): boolean {
  if (!provided || expected.length === 0) {
    return false;
  }
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}
