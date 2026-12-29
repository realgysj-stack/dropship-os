import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Deployed as a GitHub Pages project site: https://realgysj-stack.github.io/elberto-shops/
 * `base` keeps every emitted asset path under /elberto-shops/.
 */
const DEFAULT_API_BASE_URL = "https://elberto-shops.onrender.com";

export default defineConfig(({ mode }) => {
  // Third argument "" loads every variable in .env files, not just VITE_-prefixed ones.
  const env = loadEnv(mode, ".", "");
  const apiBaseUrl = (env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, "");

  return {
    base: "/elberto-shops/",
    plugins: [react()],
    define: {
      // Build-time constant so the API host can be swapped without touching source.
      __API_BASE_URL__: JSON.stringify(apiBaseUrl),
    },
    build: {
      outDir: "dist",
      sourcemap: false,
      target: "es2022",
    },
    server: {
      port: 5173,
    },
  };
});
