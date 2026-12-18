import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "./index";

describe("protocol scaffold", () => {
  it("exposes protocol version", () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });
});
