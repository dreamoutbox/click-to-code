import { AckMessage } from "./ack-message.js";
import { ErrorCode } from "./error-code.js";
import { ErrorMessage } from "./error-message.js";
import { PingMessage, PongMessage } from "./heartbeat-message.js";
import { MessageType } from "./message-type.js";
import { RevealMessage } from "./reveal-message.js";
import { isPositiveInteger } from "./source-location.js";

/**
 * Union of all valid wire messages defined by the protocol.
 */
export type ProtocolMessage =
  | RevealMessage
  | AckMessage
  | ErrorMessage
  | PingMessage
  | PongMessage;

/**
 * Discriminated result returned by `parseMessage`.
 */
export type ParseMessageResult =
  | { ok: true; message: ProtocolMessage }
  | { ok: false; error: string };

const VALID_ERROR_CODES = new Set<string>(Object.values(ErrorCode));

/**
 * Checks whether an optional numeric range field is either omitted or a
 * positive 1-based integer.
 *
 * @param record - Untrusted JSON object.
 * @param fieldName - Property name to validate.
 * @returns Error message string if invalid, otherwise null.
 */
function validateOptionalPositiveInt(
  record: Record<string, unknown>,
  fieldName: string,
): string | null {
  const value = record[fieldName];
  if (value === undefined) {
    return null;
  }
  if (!isPositiveInteger(value)) {
    return `Field "${fieldName}" must be a positive integer`;
  }
  return null;
}

/**
 * Validates a raw object with `type === MessageType.Reveal`.
 *
 * @param record - Untrusted object parsed from JSON.
 * @returns ParseMessageResult with a typed RevealMessage or validation error.
 */
function parseRevealMessage(record: Record<string, unknown>): ParseMessageResult {
  if (typeof record.file !== "string" || record.file.trim().length === 0) {
    return { ok: false, error: 'Field "file" must be a non-empty string' };
  }

  if (!isPositiveInteger(record.line)) {
    return { ok: false, error: 'Field "line" must be a positive integer' };
  }

  const optionalFields = ["column", "endLine", "endColumn"] as const;
  for (const fieldName of optionalFields) {
    const fieldError = validateOptionalPositiveInt(record, fieldName);
    if (fieldError !== null) {
      return { ok: false, error: fieldError };
    }
  }

  const endLine = record.endLine as number | undefined;
  if (endLine !== undefined && endLine < record.line) {
    return { ok: false, error: 'Field "endLine" cannot be less than "line"' };
  }

  if (
    record.origin !== undefined &&
    (typeof record.origin !== "string" || record.origin.trim().length === 0)
  ) {
    return { ok: false, error: 'Field "origin" must be a non-empty string when present' };
  }

  const message: RevealMessage = {
    type: MessageType.Reveal,
    file: record.file.trim(),
    line: record.line,
  };

  if (record.column !== undefined) {
    message.column = record.column as number;
  }
  if (endLine !== undefined) {
    message.endLine = endLine;
  }
  if (record.endColumn !== undefined) {
    message.endColumn = record.endColumn as number;
  }
  if (typeof record.origin === "string") {
    message.origin = record.origin.trim();
  }

  return { ok: true, message };
}

/**
 * Validates a raw object with `type === MessageType.Ack`.
 *
 * @param record - Untrusted object parsed from JSON.
 * @returns ParseMessageResult with an AckMessage or validation error.
 */
function parseAckMessage(record: Record<string, unknown>): ParseMessageResult {
  if (record.file !== undefined && typeof record.file !== "string") {
    return { ok: false, error: 'Field "file" must be a string when present' };
  }
  const message: AckMessage = { type: MessageType.Ack };
  if (record.file !== undefined) {
    message.file = record.file;
  }
  return { ok: true, message };
}

/**
 * Validates a raw object with `type === MessageType.Error`.
 *
 * @param record - Untrusted object parsed from JSON.
 * @returns ParseMessageResult with an ErrorMessage or validation error.
 */
function parseErrorMessage(record: Record<string, unknown>): ParseMessageResult {
  if (typeof record.code !== "string" || !VALID_ERROR_CODES.has(record.code)) {
    return { ok: false, error: 'Field "code" must be a valid ErrorCode' };
  }
  if (typeof record.message !== "string" || record.message.trim().length === 0) {
    return { ok: false, error: 'Field "message" must be a non-empty string' };
  }
  return {
    ok: true,
    message: {
      type: MessageType.Error,
      code: record.code as ErrorCode,
      message: record.message,
    },
  };
}

/**
 * Parses and validates an untrusted JSON string or object into a typed
 * `ProtocolMessage`.
 *
 * @param raw - Raw JSON text received over WebSocket or a pre-parsed value.
 * @returns Discriminated result containing the typed message or an error string.
 * @example
 * parseMessage('{"type":"reveal","file":"src/App.tsx","line":10}');
 */
export function parseMessage(raw: unknown): ParseMessageResult {
  let candidate: unknown = raw;

  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw);
    } catch {
      return { ok: false, error: "Malformed JSON payload" };
    }
  }

  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { ok: false, error: "Message payload must be a JSON object" };
  }

  const record = candidate as Record<string, unknown>;
  switch (record.type) {
    case MessageType.Reveal:
      return parseRevealMessage(record);
    case MessageType.Ack:
      return parseAckMessage(record);
    case MessageType.Error:
      return parseErrorMessage(record);
    case MessageType.Ping:
      return { ok: true, message: { type: MessageType.Ping } };
    case MessageType.Pong:
      return { ok: true, message: { type: MessageType.Pong } };
    default:
      return { ok: false, error: 'Field "type" is missing or unsupported' };
  }
}
