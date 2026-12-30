/// <reference types="vite/client" />

/** Injected by vite.config.ts `define`. */
declare const __API_BASE_URL__: string;

/** Firebase web config injected by vite.config.ts `define`; null when it is incomplete. */
declare const __FIREBASE_CONFIG__: {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
} | null;
