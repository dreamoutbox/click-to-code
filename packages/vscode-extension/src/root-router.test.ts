import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ErrorCode } from "@click-to-code/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildEffectiveRoots,
  normalizeProjectRoots,
  type ResolvedProjectRoot,
} from "./project-root.js";
import { matchesOriginPattern, routeRevealRequest } from "./root-router.js";
import { RouteOutcome } from "./route-outcome.js";

describe("root-router", () => {
  let tempBase: string;
  let frontendDir: string;
  let adminDir: string;
  let frontendApp: string;
  let adminApp: string;
  let adminOnlyFile: string;
  let outsideSecret: string;
  let roots: ResolvedProjectRoot[];

  beforeEach(() => {
    tempBase = mkdtempSync(join(tmpdir(), "click-to-code-router-"));
    frontendDir = join(tempBase, "frontend");
    adminDir = join(tempBase, "admin-dashboard");
    mkdirSync(join(frontendDir, "src"), { recursive: true });
    mkdirSync(join(adminDir, "src"), { recursive: true });

    frontendApp = join(frontendDir, "src", "App.tsx");
    adminApp = join(adminDir, "src", "App.tsx");
    adminOnlyFile = join(adminDir, "src", "Users.tsx");
    outsideSecret = join(tempBase, "secret.env");

    writeFileSync(frontendApp, "export const FrontendApp = () => null;\n");
    writeFileSync(adminApp, "export const AdminApp = () => null;\n");
    writeFileSync(adminOnlyFile, "export const Users = () => null;\n");
    writeFileSync(outsideSecret, "SECRET=1\n");

    const configured = normalizeProjectRoots([
      {
        id: "r1",
        name: "Frontend",
        path: "./frontend",
        originPattern: "localhost:3000",
        enabled: true,
      },
      {
        id: "r2",
        name: "Admin Dashboard",
        path: "./admin-dashboard",
        originPattern: "http://localhost:3001",
        enabled: true,
      },
    ]);
    roots = buildEffectiveRoots(configured, [tempBase]);
  });

  afterEach(() => {
    rmSync(tempBase, { recursive: true, force: true });
  });

  it("matches origin patterns with or without scheme, wildcards, commas, and loopback aliases", () => {
    expect(matchesOriginPattern("http://localhost:3000", "localhost:3000")).toBe(true);
    expect(matchesOriginPattern("https://localhost:3000/", "localhost:3000")).toBe(true);
    expect(matchesOriginPattern("http://127.0.0.1:3000", "localhost:3000")).toBe(true);
    expect(matchesOriginPattern("http://[::1]:3000", "localhost:3000")).toBe(true);
    expect(matchesOriginPattern("http://localhost:5173", "localhost:3000, localhost:5173")).toBe(true);
    expect(matchesOriginPattern("http://localhost:3001", "http://localhost:3001")).toBe(true);
    expect(matchesOriginPattern("https://localhost:3001", "http://localhost:3001")).toBe(false);
    expect(matchesOriginPattern("http://app.dev.local:5173", "*.dev.local:5173")).toBe(true);
  });

  it("prefers unpinned roots over roots pinned to a different origin port", () => {
    const mixedRoots = roots.map((root) =>
      root.id === "r1" ? { ...root, originPattern: undefined } : root,
    );
    const result = routeRevealRequest("src/App.tsx", "http://localhost:3000", mixedRoots);
    expect(result.outcome).toBe(RouteOutcome.Resolved);
    if (result.outcome === RouteOutcome.Resolved) {
      expect(result.filePath).toBe(frontendApp);
      expect(result.root.name).toBe("Frontend");
    }
  });

  it("routes identical relative paths to the matching origin root", () => {
    const frontResult = routeRevealRequest("src/App.tsx", "http://localhost:3000", roots);
    expect(frontResult.outcome).toBe(RouteOutcome.Resolved);
    if (frontResult.outcome === RouteOutcome.Resolved) {
      expect(frontResult.filePath).toBe(frontendApp);
      expect(frontResult.root.name).toBe("Frontend");
    }

    const adminResult = routeRevealRequest("src/App.tsx", "http://localhost:3001", roots);
    expect(adminResult.outcome).toBe(RouteOutcome.Resolved);
    if (adminResult.outcome === RouteOutcome.Resolved) {
      expect(adminResult.filePath).toBe(adminApp);
      expect(adminResult.root.name).toBe("Admin Dashboard");
    }
  });

  it("resolves absolute path inside one root without needing origin", () => {
    const result = routeRevealRequest(adminApp, undefined, roots);
    expect(result.outcome).toBe(RouteOutcome.Resolved);
    if (result.outcome === RouteOutcome.Resolved) {
      expect(result.filePath).toBe(adminApp);
      expect(result.root.name).toBe("Admin Dashboard");
    }
  });

  it("resolves unique relative file across roots without origin", () => {
    const result = routeRevealRequest("src/Users.tsx", undefined, roots);
    expect(result.outcome).toBe(RouteOutcome.Resolved);
    if (result.outcome === RouteOutcome.Resolved) {
      expect(result.filePath).toBe(adminOnlyFile);
    }
  });

  it("returns Ambiguous when relative file exists in multiple roots and no origin matches", () => {
    const result = routeRevealRequest("src/App.tsx", "http://localhost:9999", roots);
    expect(result.outcome).toBe(RouteOutcome.Ambiguous);
    if (result.outcome === RouteOutcome.Ambiguous) {
      expect(result.candidates).toHaveLength(2);
    }
  });

  it("rejects traversal and outside-root paths even when origin matches", () => {
    const traversal = routeRevealRequest("../secret.env", "http://localhost:3000", roots);
    expect(traversal.outcome).toBe(RouteOutcome.Error);
    if (traversal.outcome === RouteOutcome.Error) {
      expect(traversal.code).toBe(ErrorCode.OutsideRoot);
    }

    const outsideAbs = routeRevealRequest(outsideSecret, undefined, roots);
    expect(outsideAbs.outcome).toBe(RouteOutcome.Error);
    if (outsideAbs.outcome === RouteOutcome.Error) {
      expect(outsideAbs.code).toBe(ErrorCode.OutsideRoot);
    }
  });

  it("ignores disabled roots", () => {
    const withAdminDisabled = roots.map((root) =>
      root.id === "r2" ? { ...root, enabled: false } : root,
    );
    const result = routeRevealRequest("src/App.tsx", undefined, withAdminDisabled);
    expect(result.outcome).toBe(RouteOutcome.Resolved);
    if (result.outcome === RouteOutcome.Resolved) {
      expect(result.filePath).toBe(frontendApp);
    }
  });
});
