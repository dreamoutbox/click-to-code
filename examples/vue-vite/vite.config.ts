import { sourceAttrPlugin } from "@click-to-code/vite-plugin-source-attr";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sourceAttrPlugin(), vue()],
});
