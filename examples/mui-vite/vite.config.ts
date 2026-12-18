import { sourceAttrPlugin } from "@click-to-code/vite-plugin-source-attr";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sourceAttrPlugin(), react()],
});
