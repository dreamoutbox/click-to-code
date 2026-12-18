import { describe, expect, it } from "vitest";
import { formatSourceLocation, parseSourceLocation } from "./source-location.js";

describe("parseSourceLocation", () => {
  it("parses relative path with line and column", () => {
    expect(parseSourceLocation("src/App.tsx:12:4")).toEqual({
      file: "src/App.tsx",
      line: 12,
      column: 4,
    });
  });

  it("parses relative path with line only", () => {
    expect(parseSourceLocation("src/App.tsx:42")).toEqual({
      file: "src/App.tsx",
      line: 42,
    });
  });

  it("preserves Windows drive letters", () => {
    expect(parseSourceLocation("C:\\workspace\\src\\App.tsx:8:2")).toEqual({
      file: "C:\\workspace\\src\\App.tsx",
      line: 8,
      column: 2,
    });
  });

  it("preserves colons in unix paths", () => {
    expect(parseSourceLocation("/projects/app:v2/src/index.ts:100")).toEqual({
      file: "/projects/app:v2/src/index.ts",
      line: 100,
    });
  });

  it("trims surrounding whitespace", () => {
    expect(parseSourceLocation("  src/main.ts:3:1  ")).toEqual({
      file: "src/main.ts",
      line: 3,
      column: 1,
    });
  });

  it("parses full line/column ranges and line-only ranges", () => {
    expect(parseSourceLocation("src/CounterCard.tsx:7:5-20:15")).toEqual({
      file: "src/CounterCard.tsx",
      line: 7,
      column: 5,
      endLine: 20,
      endColumn: 15,
    });
    expect(parseSourceLocation("my-app/card-v2.tsx:7-20")).toEqual({
      file: "my-app/card-v2.tsx",
      line: 7,
      endLine: 20,
    });
    expect(parseSourceLocation("C:\\my-app\\src\\App.tsx:8:2-15:10")).toEqual({
      file: "C:\\my-app\\src\\App.tsx",
      line: 8,
      column: 2,
      endLine: 15,
      endColumn: 10,
    });
  });

  it("rejects empty, missing line, zero, negative, or inverted ranges", () => {
    expect(parseSourceLocation("")).toBeNull();
    expect(parseSourceLocation("   ")).toBeNull();
    expect(parseSourceLocation("src/App.tsx")).toBeNull();
    expect(parseSourceLocation("src/App.tsx:0")).toBeNull();
    expect(parseSourceLocation("src/App.tsx:-5")).toBeNull();
    expect(parseSourceLocation(":10:2")).toBeNull();
    expect(parseSourceLocation("src/App.tsx:abc")).toBeNull();
    expect(parseSourceLocation("src/App.tsx:20:5-7:1")).toBeNull();
    expect(parseSourceLocation("src/App.tsx:7:0-20:5")).toBeNull();
  });
});

describe("formatSourceLocation", () => {
  it("formats with and without column or end range", () => {
    expect(formatSourceLocation({ file: "src/App.tsx", line: 10, column: 3 })).toBe(
      "src/App.tsx:10:3",
    );
    expect(formatSourceLocation({ file: "src/App.tsx", line: 10 })).toBe(
      "src/App.tsx:10",
    );
    expect(
      formatSourceLocation({
        file: "src/CounterCard.tsx",
        line: 7,
        column: 5,
        endLine: 20,
        endColumn: 15,
      }),
    ).toBe("src/CounterCard.tsx:7:5-20:15");
    expect(
      formatSourceLocation({
        file: "src/CounterCard.tsx",
        line: 7,
        endLine: 20,
      }),
    ).toBe("src/CounterCard.tsx:7-20");
  });
});
