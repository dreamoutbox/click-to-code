import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MessageType } from "@click-to-code/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatSavedComments } from "./comment-formatter.js";
import { buildEffectiveRoots, normalizeProjectRoots } from "./project-root.js";

describe("formatSavedComments", () => {
  let tempBase: string;

  beforeEach(() => {
    tempBase = mkdtempSync(join(tmpdir(), "click-to-code-comments-"));
    mkdirSync(join(tempBase, "frontend", "src"), { recursive: true });
    writeFileSync(join(tempBase, "frontend", "src", "CounterCard.tsx"), "export {};\n");
  });

  afterEach(() => {
    rmSync(tempBase, { recursive: true, force: true });
  });

  it("resolves paths via project roots and formats line ranges cleanly", () => {
    const roots = buildEffectiveRoots(
      normalizeProjectRoots([
        {
          id: "r1",
          name: "frontend",
          path: "./frontend",
          originPattern: "localhost:3000",
          enabled: true,
        },
      ]),
      [tempBase],
    );

    const output = formatSavedComments(
      {
        type: MessageType.SaveComments,
        origin: "http://localhost:3000",
        pageUrl: "http://localhost:3000/",
        comments: [
          {
            id: "c1",
            text: "Make the card wider",
            locations: [{ file: "src/CounterCard.tsx", line: 7, column: 5, endLine: 20, endColumn: 15 }],
          },
          {
            id: "c2",
            text: "Add dark mode toggle",
            locations: [],
          },
        ],
      },
      roots,
      tempBase,
    );

    expect(output).toBe(
      [
        "[1] frontend/src/CounterCard.tsx:L7-L20",
        "Make the card wider",
        "",
        "[2] http://localhost:3000/",
        "Add dark mode toggle",
      ].join("\n"),
    );
  });

  it("resolves vanilla HTML comment element fingerprints into exact file line ranges", () => {
    const vanillaDir = join(tempBase, "vanilla-html");
    mkdirSync(vanillaDir, { recursive: true });
    writeFileSync(
      join(vanillaDir, "index.html"),
      [
        "<!DOCTYPE html>",
        "<html>",
        "<body>",
        '  <form id="feedback-form" class="stack">',
        '    <input id="email-input" type="email" />',
        '    <button id="submit-feedback-btn" type="submit">Send Feedback</button>',
        "  </form>",
        "</body>",
        "</html>",
      ].join("\n"),
    );

    const roots = buildEffectiveRoots(
      normalizeProjectRoots([
        {
          id: "v1",
          name: "vanilla-html",
          path: "./vanilla-html",
          originPattern: "localhost:3003",
          enabled: true,
        },
      ]),
      [tempBase],
    );

    const output = formatSavedComments(
      {
        type: MessageType.SaveComments,
        origin: "http://localhost:3003",
        pageUrl: "http://localhost:3003/",
        comments: [
          {
            id: "c1",
            text: "make input and button stay in same line",
            locations: [],
            elements: [
              {
                tag: "form",
                id: "feedback-form",
                classes: ["stack"],
                pagePath: "/",
              },
              {
                tag: "button",
                id: "submit-feedback-btn",
                text: "Send Feedback",
                pagePath: "/",
              },
            ],
          },
        ],
      },
      roots,
      tempBase,
    );

    expect(output).toBe(
      [
        "[1] vanilla-html/index.html:L4-L7",
        "make input and button stay in same line",
      ].join("\n"),
    );
  });
});
