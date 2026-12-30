import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Deployed as a GitHub Pages project site: https://realgysj-stack.github.io/elberto-shops/
 * `base` keeps every emitted asset path under /elberto-shops/.
 */
const DEFAULT_API_BASE_URL = "https://dropship-os.onrender.com";

/** Firebase web config suffixes, accepted with either the VITE_ or NEXT_PUBLIC_ prefix. */
const FIREBASE_SUFFIXES = [
  "API_KEY",
  "AUTH_DOMAIN",
  "PROJECT_ID",
  "STORAGE_BUCKET",
  "MESSAGING_SENDER_ID",
  "APP_ID",
] as const;

type FirebaseSuffix = (typeof FIREBASE_SUFFIXES)[number];

function readFirebaseEnv(env: Record<string, string>): Record<FirebaseSuffix, string> {
  const values = {} as Record<FirebaseSuffix, string>;
  for (const suffix of FIREBASE_SUFFIXES) {
    const value = env[`VITE_FIREBASE_${suffix}`] || env[`NEXT_PUBLIC_FIREBASE_${suffix}`] || "";
    values[suffix] = value.trim();
  }
  return values;
}

/**
 * The Firebase web config, or null when it is missing pieces. A half-filled config would only
 * produce broken sign-in attempts, so the storefront falls back to its own password form instead.
 */
function firebaseConfig(env: Record<string, string>): Record<string, string> | null {
  const values = readFirebaseEnv(env);
  if (!values.API_KEY || !values.AUTH_DOMAIN || !values.PROJECT_ID || !values.APP_ID) return null;
  const config: Record<string, string> = {
    apiKey: values.API_KEY,
    authDomain: values.AUTH_DOMAIN,
    projectId: values.PROJECT_ID,
    appId: values.APP_ID,
  };
  if (values.STORAGE_BUCKET) config.storageBucket = values.STORAGE_BUCKET;
  if (values.MESSAGING_SENDER_ID) config.messagingSenderId = values.MESSAGING_SENDER_ID;
  return config;
}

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
      // Build-time Firebase web config, or null so the UI can hide Google sign-in.
      __FIREBASE_CONFIG__: JSON.stringify(firebaseConfig(env)),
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
