import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  oxc: { jsx: { runtime: "automatic" } },
  server: { port: 1420, strictPort: true },
  build: { outDir: "dist", target: "es2022", emptyOutDir: true },
});
