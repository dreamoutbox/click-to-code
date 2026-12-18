import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { DataAttributeResolver } from "./resolvers/data-attribute-resolver.js";
import { collectLocationsInRect, deduplicateLocations } from "./selection-matcher.js";

function mockRect(element: Element, left: number, top: number, width: number, height: number): void {
  Object.defineProperty(element, "getBoundingClientRect", {
    value: () => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    }),
  });
}

describe("selection-matcher", () => {
  it("prunes child source ranges already enclosed by a selected parent range", () => {
    const result = deduplicateLocations([
      { file: "src/CounterCard.tsx", line: 7, column: 5, endLine: 20, endColumn: 15 },
      { file: "src/CounterCard.tsx", line: 15, column: 7, endLine: 15, endColumn: 29 },
      { file: "src/CounterCard.tsx", line: 17, column: 7, endLine: 19, endColumn: 16 },
    ]);

    expect(result).toEqual([
      { file: "src/CounterCard.tsx", line: 7, column: 5, endLine: 20, endColumn: 15 },
    ]);
  });

  it("collects distinct sibling elements covered by a drag box without grabbing an unenclosed parent", () => {
    const dom = new JSDOM(`
      <section id="card" data-source="src/CounterCard.tsx:7:5-20:15">
        <h2 id="title" data-source="src/CounterCard.tsx:15:7-15:29">React Counter</h2>
        <button id="btn" data-source="src/CounterCard.tsx:17:7-19:16">Increment</button>
      </section>
    `);
    const doc = dom.window.document;
    mockRect(doc.getElementById("card")!, 0, 0, 400, 400);
    mockRect(doc.getElementById("title")!, 20, 20, 150, 30);
    mockRect(doc.getElementById("btn")!, 20, 70, 100, 30);

    const resolver = new DataAttributeResolver();
    const locations = collectLocationsInRect(
      { left: 10, top: 15, width: 170, height: 90 },
      (el) => resolver.resolve(el),
      doc,
    );

    expect(locations).toEqual([
      { file: "src/CounterCard.tsx", line: 15, column: 7, endLine: 15, endColumn: 29 },
      { file: "src/CounterCard.tsx", line: 17, column: 7, endLine: 19, endColumn: 16 },
    ]);
  });

  it("selects the enclosing parent when the drag covers the whole card", () => {
    const dom = new JSDOM(`
      <section id="card" data-source="src/CounterCard.tsx:7:5-20:15">
        <h2 id="title" data-source="src/CounterCard.tsx:15:7-15:29">React Counter</h2>
      </section>
    `);
    const doc = dom.window.document;
    mockRect(doc.getElementById("card")!, 10, 10, 200, 150);
    mockRect(doc.getElementById("title")!, 20, 20, 100, 30);

    const resolver = new DataAttributeResolver();
    const locations = collectLocationsInRect(
      { left: 5, top: 5, width: 220, height: 170 },
      (el) => resolver.resolve(el),
      doc,
    );

    expect(locations).toEqual([
      { file: "src/CounterCard.tsx", line: 7, column: 5, endLine: 20, endColumn: 15 },
    ]);
  });
});
