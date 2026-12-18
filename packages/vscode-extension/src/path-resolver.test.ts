import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ErrorCode } from "@click-to-code/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPathInsideRoot, resolveWorkspaceFile } from "./path-resolver.js";

describe("path-resolver", () => {
  let tempBase: string;
  let workspaceRoot: string;
  let outsideFile: string;
  let appFile: string;

  beforeEach(() => {
    tempBase = mkdtempSync(join(tmpdir(), "click-to-code-test-"));
    workspaceRoot = join(tempBase, "project");
    mkdirSync(join(workspaceRoot, "src"), { recursive: true });
    appFile = join(workspaceRoot, "src", "App.tsx");
    outsideFile = join(tempBase, "secret.txt");
    writeFileSync(appFile, "export const App = () => null;\n");
    writeFileSync(outsideFile, "do not read\n");
  });

  afterEach(() => {
    rmSync(tempBase, { recursive: true, force: true });
  });

  it("checks containment accurately including prefix collisions", () => {
    expect(isPathInsideRoot(appFile, workspaceRoot)).toBe(true);
    expect(isPathInsideRoot(join(tempBase, "project-other", "a.ts"), workspaceRoot)).toBe(false);
  });

  it("resolves workspace-relative paths inside root", () => {
    const result = resolveWorkspaceFile("src/App.tsx", [workspaceRoot]);
    expect(result).toEqual({
      ok: true,
      filePath: appFile,
      rootPath: workspaceRoot,
    });
  });

  it("resolves absolute paths inside root", () => {
    const result = resolveWorkspaceFile(appFile, [workspaceRoot]);
    expect(result).toEqual({
      ok: true,
      filePath: appFile,
      rootPath: workspaceRoot,
    });
  });

  it("rejects absolute paths outside workspace roots", () => {
    const result = resolveWorkspaceFile(outsideFile, [workspaceRoot]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe(ErrorCode.OutsideRoot);
    }
  });

  it("rejects path traversal attempts", () => {
    const result = resolveWorkspaceFile("../secret.txt", [workspaceRoot]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe(ErrorCode.OutsideRoot);
    }
  });

  it("returns FileNotFound when file inside root does not exist", () => {
    const result = resolveWorkspaceFile("src/Missing.tsx", [workspaceRoot]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe(ErrorCode.FileNotFound);
    }
  });

  it("returns OutsideRoot when no workspace roots exist", () => {
    const result = resolveWorkspaceFile("src/App.tsx", []);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe(ErrorCode.OutsideRoot);
    }
  });
});
