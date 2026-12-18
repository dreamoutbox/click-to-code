import { resolve } from "node:path";
import { build } from "vite";

const isWatch = process.argv.includes("--watch");
const rootDir = import.meta.dirname;

/**
 * Builds the Chrome MV3 extension using Vite:
 * 1. Main bundle (popup.html + ES module background service worker + public assets).
 * 2. Standalone IIFE bundle for content.js (MV3 content scripts cannot use static ES imports).
 */
async function runBuild() {
  const watchOption = isWatch ? {} : null;

  await build({
    configFile: false,
    root: rootDir,
    publicDir: resolve(rootDir, "public"),
    build: {
      outDir: "dist",
      emptyOutDir: true,
      watch: watchOption,
      rollupOptions: {
        input: {
          background: resolve(rootDir, "src/background.ts"),
          popup: resolve(rootDir, "popup.html"),
        },
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "chunks/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  });

  await build({
    configFile: false,
    root: rootDir,
    publicDir: false,
    build: {
      outDir: "dist",
      emptyOutDir: false,
      watch: watchOption,
      lib: {
        entry: resolve(rootDir, "src/content.ts"),
        name: "ClickToCodeContent",
        formats: ["iife"],
        fileName: () => "content.js",
      },
    },
  });

  await build({
    configFile: false,
    root: rootDir,
    publicDir: false,
    build: {
      outDir: "dist",
      emptyOutDir: false,
      watch: watchOption,
      lib: {
        entry: resolve(rootDir, "src/page-bridge.ts"),
        name: "ClickToCodePageBridge",
        formats: ["iife"],
        fileName: () => "page-bridge.js",
      },
    },
  });
}

await runBuild();
