import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { discoverFrontendProjects } from "./project-discoverer.js";

describe("project-discoverer", () => {
  let tempBase: string;

  beforeEach(() => {
    tempBase = mkdtempSync(join(tmpdir(), "click-to-code-discover-"));

    // Workspace root (should be skipped)
    writeFileSync(join(tempBase, "pnpm-workspace.yaml"), "packages:\n  - 'apps/*'\n");
    writeFileSync(join(tempBase, "package.json"), JSON.stringify({ name: "monorepo", private: true }));

    // Vite frontend app (should be discovered with port 3000)
    const reactApp = join(tempBase, "apps", "frontend");
    mkdirSync(reactApp, { recursive: true });
    writeFileSync(join(reactApp, "index.html"), "<html><body><div id='root'></div></body></html>");
    writeFileSync(
      join(reactApp, "package.json"),
      JSON.stringify({ scripts: { dev: "vite --port 3000" }, devDependencies: { vite: "^6.0.0" } }),
    );

    // Next.js app without index.html (should be discovered with port 4000)
    const nextApp = join(tempBase, "apps", "admin");
    mkdirSync(nextApp, { recursive: true });
    writeFileSync(
      join(nextApp, "package.json"),
      JSON.stringify({
        scripts: { dev: "next dev -p 4000" },
        dependencies: { next: "^15.0.0" },
      }),
    );

    // Non-frontend library (should be skipped)
    const libDir = join(tempBase, "packages", "protocol");
    mkdirSync(libDir, { recursive: true });
    writeFileSync(
      join(libDir, "package.json"),
      JSON.stringify({ name: "protocol", scripts: { dev: "tsc -w" } }),
    );

    // VS Code extension (should be skipped)
    const vscodeDir = join(tempBase, "packages", "vscode-ext");
    mkdirSync(vscodeDir, { recursive: true });
    writeFileSync(
      join(vscodeDir, "package.json"),
      JSON.stringify({ name: "ext", engines: { vscode: "^1.90.0" } }),
    );

    // Chrome extension (should be skipped)
    const chromeDir = join(tempBase, "packages", "chrome-ext");
    mkdirSync(join(chromeDir, "public"), { recursive: true });
    writeFileSync(join(chromeDir, "public", "manifest.json"), JSON.stringify({ manifest_version: 3 }));
    writeFileSync(join(chromeDir, "package.json"), JSON.stringify({ name: "chrome-ext" }));
  });

  afterEach(() => {
    rmSync(tempBase, { recursive: true, force: true });
  });

  it("discovers frontend apps with detected ports while skipping workspace root, libraries, and extensions", () => {
    const found = discoverFrontendProjects([tempBase]);
    expect(found).toEqual([
      {
        name: "admin",
        absolutePath: join(tempBase, "apps", "admin"),
        originPattern: "localhost:4000",
      },
      {
        name: "frontend",
        absolutePath: join(tempBase, "apps", "frontend"),
        originPattern: "localhost:3000",
      },
    ]);
  });
});
