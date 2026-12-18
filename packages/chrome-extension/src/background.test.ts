import { describe, expect, it } from "vitest";
import { getExtensionProtocolVersion } from "./background";

describe("chrome-extension scaffold", () => {
  it("reads protocol version", () => {
    expect(getExtensionProtocolVersion()).toBe(1);
  });
});
