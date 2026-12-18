import { describe, expect, it } from "vitest";
import { extractInlineSourceMap, mapGeneratedPosition } from "./source-map-resolver.js";

describe("source-map-resolver", () => {
  it("decodes inline base64 source maps and maps compiled lines back to original TSX lines", () => {
    // Minimal Source Map v3 where generated line 3, col 1 maps to original line 7, col 5 (0-based 6, 4).
    // VLQ: line 1 empty, line 2 empty, line 3: genCol=0(A), srcIdx=0(A), origLine=6(M), origCol=4(I) => ";;AAMI"
    const rawMap = {
      version: 3,
      sources: ["src/CounterCard.tsx"],
      mappings: ";;AAMI",
    };
    const encoded = Buffer.from(JSON.stringify(rawMap), "utf8").toString("base64");
    const compiledJs = `// preamble\n// preamble\nreturn jsxDEV("section", {});\n//# sourceMappingURL=data:application/json;base64,${encoded}\n`;

    const extracted = extractInlineSourceMap(compiledJs);
    expect(extracted).not.toBeNull();
    expect(mapGeneratedPosition(extracted!, 3, 1)).toEqual({
      line: 7,
      column: 5,
      source: "src/CounterCard.tsx",
    });
  });

  it("picks the nearest preceding column mapping on a multi-segment line", () => {
    // Line 1: genCol=0 -> orig (1, 1); genCol=10 -> orig (15, 7)
    // Segment 1: AAAA (0,0,0,0) -> (1, 1)
    // Segment 2: UAcM (genCol +10 = U, src +0 = A, origLine +14 = c, origCol +6 = M) -> (15, 7)
    const map = {
      version: 3,
      sources: ["src/App.tsx"],
      mappings: "AAAA,UAcM",
    };

    expect(mapGeneratedPosition(map, 1, 5)).toEqual({
      line: 1,
      column: 1,
      source: "src/App.tsx",
    });
    expect(mapGeneratedPosition(map, 1, 14)).toEqual({
      line: 15,
      column: 7,
      source: "src/App.tsx",
    });
  });
});
