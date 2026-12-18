import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  detectOriginPatternForDir,
  detectProjectPort,
  extractPortFromScript,
} from "./port-detector.js";

describe("port-detector", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "click-to-code-port-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("extracts explicit port flags and PORT env assignments from scripts", () => {
    expect(extractPortFromScript("vite --port 3000")).toBe(3000);
    expect(extractPortFromScript("vite --port=3002")).toBe(3002);
    expect(extractPortFromScript("next dev -p 4000")).toBe(4000);
    expect(extractPortFromScript("PORT=3003 node server.mjs")).toBe(3003);
    expect(extractPortFromScript("vite")).toBeNull();
  });

  it("detects port from package.json dev script", () => {
    writeFileSync(
      join(tempDir, "package.json"),
      JSON.stringify({ scripts: { dev: "vite --port 3000" } }),
    );
    expect(detectOriginPatternForDir(tempDir)).toBe("localhost:3000");
  });

  it("detects port from vite.config.ts when script has no --port flag", () => {
    writeFileSync(join(tempDir, "package.json"), JSON.stringify({ scripts: { dev: "vite" } }));
    writeFileSync(
      join(tempDir, "vite.config.ts"),
      "export default { server: { port: 4100 } };\n",
    );
    expect(detectProjectPort(tempDir)).toBe(4100);
  });

  it("detects port from server.mjs fallback constant", () => {
    writeFileSync(
      join(tempDir, "package.json"),
      JSON.stringify({ scripts: { dev: "node server.mjs" } }),
    );
    writeFileSync(
      join(tempDir, "server.mjs"),
      "const PORT = Number(process.env.PORT ?? 3003);\n",
    );
    expect(detectOriginPatternForDir(tempDir)).toBe("localhost:3003");
  });

  it("falls back to default Vite port 5173 when no explicit port exists", () => {
    writeFileSync(join(tempDir, "package.json"), JSON.stringify({ scripts: { dev: "vite" } }));
    expect(detectOriginPatternForDir(tempDir)).toBe("localhost:5173");
  });

  it("returns undefined for directories without port configuration", () => {
    expect(detectOriginPatternForDir(tempDir)).toBeUndefined();
  });
});
