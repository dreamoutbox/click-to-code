import { describe, expect, it } from "vitest";
import { MessageType, PROTOCOL_VERSION, parseMessage, parseSourceLocation } from "./index.js";

describe("protocol exports", () => {
  it("exposes protocol version, enum, and parsers", () => {
    expect(PROTOCOL_VERSION).toBe(1);
    expect(MessageType.Reveal).toBe("reveal");
    expect(parseSourceLocation("src/App.tsx:2:3")?.line).toBe(2);
    expect(parseMessage({ type: MessageType.Ping }).ok).toBe(true);
  });
});
