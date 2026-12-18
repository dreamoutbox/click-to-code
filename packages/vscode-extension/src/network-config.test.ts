import { describe, expect, it } from "vitest";
import {
  generateAuthToken,
  isLoopbackHost,
  tokensMatch,
  validateHost,
  validatePort,
  validateServerConfig,
} from "./network-config.js";

describe("network-config", () => {
  it("identifies loopback vs non-loopback hosts", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("127.0.1.1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(isLoopbackHost("192.168.1.50")).toBe(false);
    expect(isLoopbackHost("::")).toBe(false);
  });

  it("validates IPv4, IPv6, and hostnames", () => {
    expect(validateHost("127.0.0.1")).toBeNull();
    expect(validateHost("0.0.0.0")).toBeNull();
    expect(validateHost("::1")).toBeNull();
    expect(validateHost("localhost")).toBeNull();
    expect(validateHost("")).not.toBeNull();
    expect(validateHost("999.0.0.1")).not.toBeNull();
    expect(validateHost("bad host!")).not.toBeNull();
  });

  it("validates port ranges", () => {
    expect(validatePort(9123)).toBeNull();
    expect(validatePort(1)).toBeNull();
    expect(validatePort(65535)).toBeNull();
    expect(validatePort(0)).not.toBeNull();
    expect(validatePort(65536)).not.toBeNull();
    expect(validatePort(9123.5)).not.toBeNull();
  });

  it("requires a token for non-loopback hosts", () => {
    expect(validateServerConfig("127.0.0.1", 9123, "")).toEqual({ ok: true });
    expect(validateServerConfig("0.0.0.0", 9123, "").ok).toBe(false);
    expect(validateServerConfig("0.0.0.0", 9123, "secret-token")).toEqual({ ok: true });
  });

  it("generates random hex tokens and compares them safely", () => {
    const tokenA = generateAuthToken();
    const tokenB = generateAuthToken();
    expect(tokenA).toMatch(/^[0-9a-f]{48}$/);
    expect(tokenA).not.toBe(tokenB);
    expect(tokensMatch(tokenA, tokenA)).toBe(true);
    expect(tokensMatch(tokenA, tokenB)).toBe(false);
    expect(tokensMatch(undefined, tokenA)).toBe(false);
  });
});
