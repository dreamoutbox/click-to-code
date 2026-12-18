import { describe, expect, it } from "vitest";
import {
  buildWebSocketUrl,
  DEFAULT_SETTINGS,
  isHostAllowed,
  parseEnabledHosts,
} from "./extension-settings.js";

describe("extension-settings", () => {
  it("builds loopback and token-authenticated WebSocket URLs", () => {
    expect(buildWebSocketUrl(DEFAULT_SETTINGS)).toBe("ws://127.0.0.1:9123");
    expect(
      buildWebSocketUrl({
        host: "192.168.1.20",
        port: 9999,
        token: "a+b=c",
        enabledHosts: ["localhost"],
      }),
    ).toBe("ws://192.168.1.20:9999?token=a%2Bb%3Dc");
    expect(
      buildWebSocketUrl({
        host: "::1",
        port: 9123,
        token: "",
        enabledHosts: ["localhost"],
      }),
    ).toBe("ws://[::1]:9123");
  });

  it("matches allowed hosts including wildcards", () => {
    expect(isHostAllowed("localhost", ["localhost", "127.0.0.1"])).toBe(true);
    expect(isHostAllowed("example.com", ["localhost", "127.0.0.1"])).toBe(false);
    expect(isHostAllowed("app.dev.local", ["*.dev.local"])).toBe(true);
    expect(isHostAllowed("dev.local", ["*.dev.local"])).toBe(false);
    expect(isHostAllowed("anything.test", ["*"])).toBe(true);
  });

  it("parses comma and newline host lists cleanly", () => {
    expect(parseEnabledHosts("localhost, 127.0.0.1\n*.local, localhost")).toEqual([
      "localhost",
      "127.0.0.1",
      "*.local",
    ]);
  });
});
