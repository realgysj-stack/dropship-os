"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Unhandled application error", error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "ui-sans-serif, system-ui, sans-serif", background: "#faf8f4", color: "#16150f" }}>
        <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center" }}>
          <p style={{ fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: "#7a776c" }}>Something broke</p>
          <h1 style={{ fontSize: 32, margin: "12px 0 0" }}>We dropped that one.</h1>
          <p style={{ maxWidth: 380, fontSize: 14, color: "#5c5a51", marginTop: 12 }}>
            An unexpected error stopped the app from rendering. Reload to try again.
          </p>
          <div style={{ display: "flex", gap: 12, marginTop: 28 }}>
            <button type="button" onClick={reset} style={{ padding: "10px 18px", borderRadius: 999, border: "1px solid #16150f", background: "#16150f", color: "#fff", cursor: "pointer" }}>
              Try again
            </button>
            <a href="/" style={{ padding: "10px 18px", borderRadius: 999, border: "1px solid #d9d5c9", color: "#16150f", textDecoration: "none" }}>
              Back home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
