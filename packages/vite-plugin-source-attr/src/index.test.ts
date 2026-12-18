import { describe, expect, it } from "vitest";
import {
  sourceAttrPlugin,
  transformHtmlSource,
  transformJsxSource,
  transformVueTemplate,
} from "./index.js";

describe("vite-plugin-source-attr", () => {
  it("configures apply='serve' so production builds are untouched", () => {
    const plugin = sourceAttrPlugin();
    expect(plugin.apply).toBe("serve");
    expect(plugin.enforce).toBe("pre");
  });

  it("injects exact 1-based line and column onto intrinsic JSX elements", () => {
    const input = [
      "export function Card() {",
      "  return (",
      "    <section className=\"card\">",
      "      <CustomHeader />",
      "      <button type=\"button\">Click</button>",
      "      <input data-source=\"manual:1:1\" />",
      "    </section>",
      "  );",
      "}",
    ].join("\n");

    const output = transformJsxSource(input, "src/Card.tsx", true);
    expect(output).not.toBeNull();
    expect(output).toContain('<section data-source="src/Card.tsx:3:5" className="card">');
    expect(output).toContain("<CustomHeader />");
    expect(output).not.toContain("<CustomHeader data-source");
    expect(output).toContain('<button data-source="src/Card.tsx:5:7" type="button">');
    expect(output).toContain('<input data-source="manual:1:1" />');
  });

  it("injects exact file line numbers inside Vue SFC <template> blocks", () => {
    const input = [
      "<script setup lang=\"ts\">",
      "const count = 0;",
      "</script>",
      "",
      "<template>",
      "  <section class=\"box\">",
      "    <CounterChild />",
      "    <button @click=\"count++\">Go</button>",
      "  </section>",
      "</template>",
    ].join("\n");

    const output = transformVueTemplate(input, "src/App.vue");
    expect(output).not.toBeNull();
    expect(output).toContain('<section data-source="src/App.vue:6:3" class="box">');
    expect(output).toContain("<CounterChild />");
    expect(output).toContain('<button data-source="src/App.vue:8:5" @click="count++">');
  });

  it("transforms plain HTML elements while skipping head, script, and comments", () => {
    const input = [
      "<!DOCTYPE html>",
      "<html>",
      "  <head><title>Demo</title></head>",
      "  <body>",
      "    <!-- <div>ignored</div> -->",
      "    <main><h1>Hello</h1></main>",
      "    <script>const x = '<span>no</span>';</script>",
      "  </body>",
      "</html>",
    ].join("\n");

    const output = transformHtmlSource(input, "index.html");
    expect(output).not.toBeNull();
    expect(output).toContain('<main data-source="index.html:6:5">');
    expect(output).toContain('<h1 data-source="index.html:6:11">');
    expect(output).toContain("<!-- <div>ignored</div> -->");
    expect(output).toContain("<script>const x = '<span>no</span>';</script>");
  });
});
