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

  it("injects full opening-to-closing ranges onto HTML tags and UI components while skipping React wrappers", () => {
    const input = [
      "export function Card() {",
      "  return (",
      "    <StrictMode>",
      "      <React.Fragment>",
      '        <section className="card">',
      '          <Button variant="contained">',
      "            Click",
      "          </Button>",
      "          <List<string> items={[]} />",
      '          <input data-source="manual:1:1" />',
      "        </section>",
      "      </React.Fragment>",
      "    </StrictMode>",
      "  );",
      "}",
    ].join("\n");

    const output = transformJsxSource(input, "src/Card.tsx", true);
    expect(output).not.toBeNull();
    expect(output).toContain("<StrictMode>");
    expect(output).not.toContain("<StrictMode data-source");
    expect(output).toContain("<React.Fragment>");
    expect(output).not.toContain("<React.Fragment data-source");
    expect(output).toContain('<section data-source="src/Card.tsx:5:9-11:19" className="card">');
    expect(output).toContain('<Button data-source="src/Card.tsx:6:11-8:20" variant="contained">');
    expect(output).toContain('<List<string> data-source="src/Card.tsx:9:11-9:38" items={[]} />');
    expect(output).toContain('<input data-source="manual:1:1" />');
  });

  it("injects full element ranges inside Vue SFC <template> blocks including components and nested tags", () => {
    const input = [
      '<script setup lang="ts">',
      "const count = 0;",
      "</script>",
      "",
      "<template>",
      '  <section class="box">',
      "    <CounterChild />",
      "    <div>",
      "      <div>Inner</div>",
      "    </div>",
      '    <button @click="count++">Go</button>',
      "  </section>",
      "</template>",
    ].join("\n");

    const output = transformVueTemplate(input, "src/App.vue");
    expect(output).not.toBeNull();
    expect(output).toContain('<section data-source="src/App.vue:6:3-12:13" class="box">');
    expect(output).toContain('<CounterChild data-source="src/App.vue:7:5-7:21" />');
    expect(output).toContain('<div data-source="src/App.vue:8:5-10:11">');
    expect(output).toContain('<div data-source="src/App.vue:9:7-9:23">Inner</div>');
    expect(output).toContain('<button data-source="src/App.vue:11:5-11:41" @click="count++">');
  });

  it("transforms plain HTML elements while skipping head, body, SPA mount divs, script, and comments", () => {
    const input = [
      "<!DOCTYPE html>",
      "<html>",
      "  <head><title>Demo</title></head>",
      "  <body>",
      '    <div id="root"></div>',
      "    <!-- <div>ignored</div> -->",
      "    <main><h1>Hello</h1></main>",
      "    <script>const x = '<span>no</span>';</script>",
      "  </body>",
      "</html>",
    ].join("\n");

    const output = transformHtmlSource(input, "index.html");
    expect(output).not.toBeNull();
    expect(output).toContain("  <body>");
    expect(output).not.toContain("<body data-source");
    expect(output).toContain('    <div id="root"></div>');
    expect(output).not.toContain('<div data-source');
    expect(output).toContain('<main data-source="index.html:7:5-7:32">');
    expect(output).toContain('<h1 data-source="index.html:7:11-7:25">');
    expect(output).toContain("<!-- <div>ignored</div> -->");
    expect(output).toContain("<script>const x = '<span>no</span>';</script>");
  });
});
