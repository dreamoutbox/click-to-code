import { describe, expect, it } from "vitest";
import { getVscodeProtocolVersion } from "./extension";

describe("vscode-extension scaffold", () => {
  it("reads protocol version", () => {
    expect(getVscodeProtocolVersion()).toBe(1);
  });
});
