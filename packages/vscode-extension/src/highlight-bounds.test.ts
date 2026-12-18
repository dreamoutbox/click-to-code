import { MessageType } from "@click-to-code/protocol";
import { describe, expect, it } from "vitest";
import { computeHighlightBounds, expandSingleLineTagBounds } from "./highlight-bounds.js";

describe("computeHighlightBounds", () => {
  it("converts 1-based line and column to 0-based bounds", () => {
    const bounds = computeHighlightBounds(
      {
        type: MessageType.Reveal,
        file: "src/App.tsx",
        line: 3,
        column: 5,
        endLine: 4,
        endColumn: 10,
      },
      10,
      () => 40,
    );

    expect(bounds).toEqual({
      startLine: 2,
      startChar: 4,
      endLine: 3,
      endChar: 9,
    });
  });

  it("clamps coordinates beyond document length", () => {
    const bounds = computeHighlightBounds(
      {
        type: MessageType.Reveal,
        file: "src/App.tsx",
        line: 99,
        column: 200,
      },
      5,
      () => 12,
    );

    expect(bounds).toEqual({
      startLine: 4,
      startChar: 12,
      endLine: 4,
      endChar: 12,
    });
  });

  it("expands a single-line opening JSX tag to its matching closing tag", () => {
    const source = [
      "export function CounterCard() {",
      "  return (",
      "    <section",
      "      style={{ padding: 16 }}",
      "    >",
      "      <h2>React Counter</h2>",
      "    </section>",
      "  );",
      "}",
    ].join("\n");

    const expanded = expandSingleLineTagBounds(source, {
      startLine: 2,
      startChar: 4,
      endLine: 2,
      endChar: 12,
    });

    expect(expanded).toEqual({
      startLine: 2,
      startChar: 4,
      endLine: 6,
      endChar: 14,
    });
  });
});
