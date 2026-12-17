import { defineConfig } from "vitest/config";
import { serviceWorker } from "./build/pwa";

export default defineConfig({
  base: "./",
  plugins: [serviceWorker()],
  build: { target: "es2022", outDir: "dist" },
  test: { include: ["tests/**/*.test.ts"] },
});
