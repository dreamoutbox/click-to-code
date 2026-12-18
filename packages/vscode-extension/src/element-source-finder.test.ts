import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findElementInRoots } from "./element-source-finder.js";
import { buildEffectiveRoots, normalizeProjectRoots } from "./project-root.js";

describe("element-source-finder", () => {
  let tempBase: string;
  let siteDir: string;
  let indexFile: string;
  let aboutFile: string;

  beforeEach(() => {
    tempBase = mkdtempSync(join(tmpdir(), "click-to-code-html-search-"));
    siteDir = join(tempBase, "vanilla-html");
    mkdirSync(siteDir, { recursive: true });

    indexFile = join(siteDir, "index.html");
    aboutFile = join(siteDir, "about.html");

    writeFileSync(
      indexFile,
      [
        "<!DOCTYPE html>",
        "<html>",
        "<body>",
        '  <section id="counter-card" class="card">',
        "    <h2>Vanilla Counter</h2>",
        '    <button id="inc-btn" class="btn primary">',
        "      Increment",
        "    </button>",
        "  </section>",
        "</body>",
        "</html>",
      ].join("\n"),
    );

    writeFileSync(
      aboutFile,
      [
        "<!DOCTYPE html>",
        "<html>",
        "<body>",
        "  <h1>About Click to Code</h1>",
        '  <button class="btn primary">Increment</button>',
        "</body>",
        "</html>",
      ].join("\n"),
    );
  });

  afterEach(() => {
    rmSync(tempBase, { recursive: true, force: true });
  });

  it("finds a multiline button in vanilla index.html by id, classes, text, and pagePath", () => {
    const roots = buildEffectiveRoots(
      normalizeProjectRoots([
        {
          id: "r1",
          name: "vanilla-html",
          path: "./vanilla-html",
          originPattern: "localhost:3003",
          enabled: true,
        },
      ]),
      [tempBase],
    );

    const result = findElementInRoots(
      {
        tag: "button",
        id: "inc-btn",
        classes: ["btn", "primary"],
        text: "Increment",
        pagePath: "/",
      },
      "http://localhost:3003",
      roots,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.filePath).toBe(indexFile);
      expect(result.location.line).toBe(6);
      expect(result.location.endLine).toBe(8);
    }
  });

  it("uses pagePath to pick about.html over index.html for matching text", () => {
    const roots = buildEffectiveRoots([], [siteDir]);
    const result = findElementInRoots(
      {
        tag: "button",
        classes: ["btn", "primary"],
        text: "Increment",
        pagePath: "/about.html",
      },
      undefined,
      roots,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.filePath).toBe(aboutFile);
      expect(result.location.line).toBe(5);
    }
  });
});
