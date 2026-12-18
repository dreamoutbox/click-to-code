import type { SourceLocation } from "@click-to-code/protocol";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { BridgeEvent, PROBE_ATTRIBUTE } from "../bridge-event.js";
import { installPageBridge } from "../page-bridge.js";
import { DataAttributeResolver } from "./data-attribute-resolver.js";
import { ReactFiberResolver } from "./react-fiber-resolver.js";
import { createDefaultResolverChain } from "./resolver-chain.js";
import { VueComponentResolver } from "./vue-component-resolver.js";

describe("source resolvers", () => {
  it("resolves data-source directly and from ancestor elements", () => {
    const dom = new JSDOM(`
      <section data-source="src/Card.tsx:14:6">
        <button id="btn"><span>Click</span></button>
      </section>
    `);
    const span = dom.window.document.querySelector("span")!;
    const resolver = new DataAttributeResolver();

    expect(resolver.resolve(span)).toEqual({
      file: "src/Card.tsx",
      line: 14,
      column: 6,
    });
  });

  it("resolves React fiber _debugSource on element and parent fibers", () => {
    const dom = new JSDOM(`<div id="root"><button id="btn">Save</button></div>`);
    const btn = dom.window.document.getElementById("btn")!;

    (btn as unknown as Record<string, unknown>).__reactFiber$test123 = {
      _debugSource: null,
      return: {
        _debugSource: {
          fileName: "/workspace/src/SaveButton.tsx",
          lineNumber: 27,
          columnNumber: 9,
        },
      },
    };

    const resolver = new ReactFiberResolver();
    expect(resolver.resolve(btn)).toEqual({
      file: "/workspace/src/SaveButton.tsx",
      line: 27,
      column: 9,
    });
  });

  it("resolves React 19 _debugStack frames without needing a Vite plugin", () => {
    const dom = new JSDOM(`<button id="btn">Increment</button>`);
    const btn = dom.window.document.getElementById("btn")!;

    (btn as unknown as Record<string, unknown>).__reactFiber$r19 = {
      _debugStack: {
        stack: [
          "Error: react-stack-top-frame",
          "    at jsxDEV (http://localhost:3000/node_modules/.vite/deps/react_jsx-dev-runtime.js:12:5)",
          "    at CounterCard (http://localhost:3000/src/CounterCard.tsx?t=170000:17:7)",
          "    at App (http://localhost:3000/src/App.tsx:9:7)",
        ].join("\n"),
      },
    };

    const resolver = new ReactFiberResolver();
    expect(resolver.resolve(btn)).toEqual({
      file: "src/CounterCard.tsx",
      line: 17,
      column: 7,
      compiledUrl: "http://localhost:3000/src/CounterCard.tsx?t=170000",
    });
  });

  it("resolves Vue 3 __vueParentComponent.__file and Vue 2 __vue__.$options.__file", () => {
    const dom = new JSDOM(`
      <div id="vue3"><span id="v3-child">Hi</span></div>
      <div id="vue2"><span id="v2-child">Hi</span></div>
    `);
    const v3Parent = dom.window.document.getElementById("vue3")!;
    const v3Child = dom.window.document.getElementById("v3-child")!;
    const v2Child = dom.window.document.getElementById("v2-child")!;

    (v3Parent as unknown as Record<string, unknown>).__vueParentComponent = {
      type: { __file: "src/components/Counter.vue" },
    };
    (v2Child as unknown as Record<string, unknown>).__vue__ = {
      $options: { __file: "src/LegacyBanner.vue" },
    };

    const resolver = new VueComponentResolver();
    expect(resolver.resolve(v3Child)).toEqual({
      file: "src/components/Counter.vue",
      line: 1,
    });
    expect(resolver.resolve(v2Child)).toEqual({
      file: "src/LegacyBanner.vue",
      line: 1,
    });
  });

  it("prioritizes data-source over framework resolvers in the default chain", () => {
    const dom = new JSDOM(`<button id="btn" data-source="src/App.tsx:42:3">Go</button>`);
    const btn = dom.window.document.getElementById("btn")!;
    (btn as unknown as Record<string, unknown>).__reactFiber$xyz = {
      _debugSource: {
        fileName: "src/Fallback.tsx",
        lineNumber: 5,
      },
    };

    const chain = createDefaultResolverChain();
    expect(chain.resolve(btn)).toEqual({
      file: "src/App.tsx",
      line: 42,
      column: 3,
    });
  });

  it("bridges resolve requests across CustomEvent in the page window", () => {
    const dom = new JSDOM(`<div id="app"><button id="target">Click</button></div>`);
    const win = dom.window as unknown as Window & typeof globalThis;
    const target = dom.window.document.getElementById("target")!;
    (target as unknown as Record<string, unknown>).__vueParentComponent = {
      type: { __file: "src/App.vue" },
    };

    // Provide minimal CSS.escape in jsdom if absent.
    if (!("CSS" in globalThis)) {
      (globalThis as unknown as { CSS: { escape: (value: string) => string } }).CSS = {
        escape: (value: string) => value,
      };
    }

    const teardown = installPageBridge(win);
    let received: SourceLocation | null = null;

    win.addEventListener(BridgeEvent.ResolveResponse, (event: Event) => {
      const detail = (event as CustomEvent<{ requestId: string; location: SourceLocation | null }>)
        .detail;
      if (detail.requestId === "r1") {
        received = detail.location;
      }
    });

    target.setAttribute(PROBE_ATTRIBUTE, "p1");
    win.dispatchEvent(
      new win.CustomEvent(BridgeEvent.ResolveRequest, {
        detail: { requestId: "r1", probeId: "p1" },
      }),
    );
    target.removeAttribute(PROBE_ATTRIBUTE);
    teardown();

    expect(received).toEqual({
      file: "src/App.vue",
      line: 1,
    });
  });
});
