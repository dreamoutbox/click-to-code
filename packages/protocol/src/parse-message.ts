import { AckMessage } from "./ack-message.js";
import type { CommentEntry } from "./comment-entry.js";
import type { ElementFingerprint } from "./element-fingerprint.js";
import { ErrorCode } from "./error-code.js";
import { ErrorMessage } from "./error-message.js";
import { PingMessage, PongMessage } from "./heartbeat-message.js";
import { MessageType } from "./message-type.js";
import { RevealMessage } from "./reveal-message.js";
import type { SaveCommentsMessage } from "./save-comments-message.js";
import type { SearchElementMessage } from "./search-element-message.js";
import { isPositiveInteger, type SourceLocation } from "./source-location.js";

/**
 * Union of all valid wire messages defined by the protocol.
 */
export type ProtocolMessage =
  | RevealMessage
  | SearchElementMessage
  | SaveCommentsMessage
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
 * Validates a SourceLocation object embedded inside a wire payload.
 *
 * @param candidate - Untrusted value expected to be a SourceLocation object.
 * @returns Normalized SourceLocation or an error string.
 */
function parseLocationRecord(
  candidate: unknown,
): { ok: true; location: SourceLocation } | { ok: false; error: string } {
  if (candidate === null || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { ok: false, error: "Location entry must be an object" };
  }

  const record = candidate as Record<string, unknown>;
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

  const location: SourceLocation = {
    file: record.file.trim(),
    line: record.line,
  };
  if (record.column !== undefined) {
    location.column = record.column as number;
  }
  if (endLine !== undefined) {
    location.endLine = endLine;
  }
  if (record.endColumn !== undefined) {
    location.endColumn = record.endColumn as number;
  }

  return { ok: true, location };
}

/**
 * Validates a raw object with `type === MessageType.Reveal`.
 *
 * @param record - Untrusted object parsed from JSON.
 * @returns ParseMessageResult with a typed RevealMessage or validation error.
 */
function parseRevealMessage(record: Record<string, unknown>): ParseMessageResult {
  const locResult = parseLocationRecord(record);
  if (!locResult.ok) {
    return locResult;
  }

  if (
    record.origin !== undefined &&
    (typeof record.origin !== "string" || record.origin.trim().length === 0)
  ) {
    return { ok: false, error: 'Field "origin" must be a non-empty string when present' };
  }

  const message: RevealMessage = {
    type: MessageType.Reveal,
    ...locResult.location,
  };

  if (typeof record.origin === "string") {
    message.origin = record.origin.trim();
  }

  return { ok: true, message };
}

/**
 * Validates an untrusted ElementFingerprint object used by SearchElement and
 * zero-plugin Comment Mode fallback.
 *
 * @param rawElement - Untrusted element fingerprint object.
 * @returns Parsed ElementFingerprint or validation error.
 */
function parseElementFingerprintRecord(
  rawElement: unknown,
): { ok: true; element: ElementFingerprint } | { ok: false; error: string } {
  if (rawElement === null || typeof rawElement !== "object" || Array.isArray(rawElement)) {
    return { ok: false, error: 'Field "element" must be an object' };
  }

  const elRecord = rawElement as Record<string, unknown>;
  if (typeof elRecord.tag !== "string" || elRecord.tag.trim().length === 0) {
    return { ok: false, error: 'Element "tag" must be a non-empty string' };
  }

  const element: ElementFingerprint = {
    tag: elRecord.tag.trim().toLowerCase(),
  };

  if (typeof elRecord.id === "string" && elRecord.id.trim().length > 0) {
    element.id = elRecord.id.trim();
  }
  if (Array.isArray(elRecord.classes)) {
    const classes = elRecord.classes
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim());
    if (classes.length > 0) {
      element.classes = classes;
    }
  }
  if (typeof elRecord.text === "string" && elRecord.text.trim().length > 0) {
    element.text = elRecord.text.trim();
  }
  if (typeof elRecord.pagePath === "string" && elRecord.pagePath.trim().length > 0) {
    element.pagePath = elRecord.pagePath.trim();
  }
  if (
    elRecord.attributes !== undefined &&
    elRecord.attributes !== null &&
    typeof elRecord.attributes === "object" &&
    !Array.isArray(elRecord.attributes)
  ) {
    const attrs: Record<string, string> = {};
    for (const [key, value] of Object.entries(elRecord.attributes as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim().length > 0) {
        attrs[key] = value.trim();
      }
    }
    if (Object.keys(attrs).length > 0) {
      element.attributes = attrs;
    }
  }

  return { ok: true, element };
}

/**
 * Validates a single comment object inside a `SaveCommentsMessage`.
 *
 * @param raw - Untrusted comment object.
 * @returns Normalized CommentEntry or validation error.
 */
function parseCommentEntry(
  raw: unknown,
): { ok: true; entry: CommentEntry } | { ok: false; error: string } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Comment entry must be an object" };
  }

  const record = raw as Record<string, unknown>;
  if (typeof record.id !== "string" || record.id.trim().length === 0) {
    return { ok: false, error: 'Comment "id" must be a non-empty string' };
  }
  if (typeof record.text !== "string" || record.text.trim().length === 0) {
    return { ok: false, error: 'Comment "text" must be a non-empty string' };
  }
  if (!Array.isArray(record.locations)) {
    return { ok: false, error: 'Comment "locations" must be an array' };
  }

  const locations: SourceLocation[] = [];
  for (const item of record.locations) {
    const parsed = parseLocationRecord(item);
    if (!parsed.ok) {
      return parsed;
    }
    locations.push(parsed.location);
  }

  let elements: ElementFingerprint[] | undefined;
  if (record.elements !== undefined) {
    if (!Array.isArray(record.elements)) {
      return { ok: false, error: 'Comment "elements" must be an array when present' };
    }
    elements = [];
    for (const item of record.elements) {
      const parsed = parseElementFingerprintRecord(item);
      if (!parsed.ok) {
        return parsed;
      }
      elements.push(parsed.element);
    }
  }

  const entry: CommentEntry = {
    id: record.id.trim(),
    text: record.text.trim(),
    locations,
  };
  if (elements && elements.length > 0) {
    entry.elements = elements;
  }

  return { ok: true, entry };
}

/**
 * Validates a raw object with `type === MessageType.SaveComments`.
 *
 * @param record - Untrusted object parsed from JSON.
 * @returns ParseMessageResult with a typed SaveCommentsMessage or validation error.
 */
function parseSaveCommentsMessage(record: Record<string, unknown>): ParseMessageResult {
  if (!Array.isArray(record.comments) || record.comments.length === 0) {
    return { ok: false, error: 'Field "comments" must be a non-empty array' };
  }

  if (
    record.origin !== undefined &&
    (typeof record.origin !== "string" || record.origin.trim().length === 0)
  ) {
    return { ok: false, error: 'Field "origin" must be a non-empty string when present' };
  }

  if (
    record.pageUrl !== undefined &&
    (typeof record.pageUrl !== "string" || record.pageUrl.trim().length === 0)
  ) {
    return { ok: false, error: 'Field "pageUrl" must be a non-empty string when present' };
  }

  const comments: CommentEntry[] = [];
  for (const item of record.comments) {
    const parsed = parseCommentEntry(item);
    if (!parsed.ok) {
      return parsed;
    }
    comments.push(parsed.entry);
  }

  const message: SaveCommentsMessage = {
    type: MessageType.SaveComments,
    comments,
  };
  if (typeof record.origin === "string") {
    message.origin = record.origin.trim();
  }
  if (typeof record.pageUrl === "string") {
    message.pageUrl = record.pageUrl.trim();
  }

  return { ok: true, message };
}

/**
 * Validates a raw object with `type === MessageType.SearchElement`.
 *
 * @param record - Untrusted object parsed from JSON.
 * @returns ParseMessageResult with a typed SearchElementMessage or validation error.
 */
function parseSearchElementMessage(record: Record<string, unknown>): ParseMessageResult {
  const parsedElement = parseElementFingerprintRecord(record.element);
  if (!parsedElement.ok) {
    return parsedElement;
  }

  if (
    record.origin !== undefined &&
    (typeof record.origin !== "string" || record.origin.trim().length === 0)
  ) {
    return { ok: false, error: 'Field "origin" must be a non-empty string when present' };
  }

  const message: SearchElementMessage = {
    type: MessageType.SearchElement,
    element: parsedElement.element,
  };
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
    case MessageType.SearchElement:
      return parseSearchElementMessage(record);
    case MessageType.SaveComments:
      return parseSaveCommentsMessage(record);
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
