import { describe, expect, it } from "vitest";
import { ErrorCode } from "./error-code.js";
import { MessageType } from "./message-type.js";
import { parseMessage } from "./parse-message.js";

describe("parseMessage", () => {
  it("parses a valid reveal message from JSON string", () => {
    const raw = JSON.stringify({
      type: MessageType.Reveal,
      file: "src/App.tsx",
      line: 15,
      column: 3,
      endLine: 18,
      endColumn: 12,
      origin: "http://localhost:3000",
    });

    expect(parseMessage(raw)).toEqual({
      ok: true,
      message: {
        type: MessageType.Reveal,
        file: "src/App.tsx",
        line: 15,
        column: 3,
        endLine: 18,
        endColumn: 12,
        origin: "http://localhost:3000",
      },
    });
  });

  it("parses a minimal reveal message from object", () => {
    expect(
      parseMessage({
        type: MessageType.Reveal,
        file: "src/index.ts",
        line: 1,
      }),
    ).toEqual({
      ok: true,
      message: {
        type: MessageType.Reveal,
        file: "src/index.ts",
        line: 1,
      },
    });
  });

  it("parses ack, error, ping, and pong messages", () => {
    expect(parseMessage({ type: MessageType.Ack, file: "src/App.tsx" })).toEqual({
      ok: true,
      message: { type: MessageType.Ack, file: "src/App.tsx" },
    });

    expect(
      parseMessage({
        type: MessageType.Error,
        code: ErrorCode.FileNotFound,
        message: "File not found",
      }),
    ).toEqual({
      ok: true,
      message: {
        type: MessageType.Error,
        code: ErrorCode.FileNotFound,
        message: "File not found",
      },
    });

    expect(parseMessage({ type: MessageType.Ping })).toEqual({
      ok: true,
      message: { type: MessageType.Ping },
    });

    expect(parseMessage({ type: MessageType.Pong })).toEqual({
      ok: true,
      message: { type: MessageType.Pong },
    });
  });

  it("rejects malformed JSON and non-object payloads", () => {
    expect(parseMessage("{not json")).toEqual({
      ok: false,
      error: "Malformed JSON payload",
    });
    expect(parseMessage(null)).toEqual({
      ok: false,
      error: "Message payload must be a JSON object",
    });
    expect(parseMessage([1, 2, 3])).toEqual({
      ok: false,
      error: "Message payload must be a JSON object",
    });
  });

  it("rejects missing or unknown message type", () => {
    expect(parseMessage({ file: "a.ts", line: 1 }).ok).toBe(false);
    expect(parseMessage({ type: "unknown", file: "a.ts", line: 1 }).ok).toBe(false);
  });

  it("rejects reveal messages with missing or invalid fields", () => {
    expect(parseMessage({ type: MessageType.Reveal, line: 1 }).ok).toBe(false);
    expect(parseMessage({ type: MessageType.Reveal, file: "   ", line: 1 }).ok).toBe(false);
    expect(parseMessage({ type: MessageType.Reveal, file: "a.ts" }).ok).toBe(false);
    expect(parseMessage({ type: MessageType.Reveal, file: "a.ts", line: 0 }).ok).toBe(false);
    expect(parseMessage({ type: MessageType.Reveal, file: "a.ts", line: 1.5 }).ok).toBe(false);
    expect(
      parseMessage({ type: MessageType.Reveal, file: "a.ts", line: 5, column: 0 }).ok,
    ).toBe(false);
    expect(
      parseMessage({ type: MessageType.Reveal, file: "a.ts", line: 10, endLine: 5 }).ok,
    ).toBe(false);
    expect(
      parseMessage({ type: MessageType.Reveal, file: "a.ts", line: 10, origin: "   " }).ok,
    ).toBe(false);
    expect(
      parseMessage({ type: MessageType.Reveal, file: "a.ts", line: 10, origin: 42 }).ok,
    ).toBe(false);
  });

  it("rejects invalid error and ack messages", () => {
    expect(
      parseMessage({ type: MessageType.Error, code: "NOPE", message: "bad" }).ok,
    ).toBe(false);
    expect(
      parseMessage({ type: MessageType.Error, code: ErrorCode.InternalError, message: "" }).ok,
    ).toBe(false);
    expect(parseMessage({ type: MessageType.Ack, file: 123 }).ok).toBe(false);
  });
});
