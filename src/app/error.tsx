"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ShopError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Unhandled route error", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <p className="eyebrow">Something broke</p>
      <h1 className="mt-3 text-[clamp(2rem,5vw,3rem)] leading-none">We dropped that one.</h1>
      <p className="mt-3 max-w-sm text-sm text-muted">
        An unexpected error stopped this page from loading. Your cart and orders are safe — try again, or head back to the shop.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="btn btn-dark">Try again</button>
        <Link href="/" className="btn btn-outline">Back home</Link>
        <Link href="/products" className="btn btn-outline">Shop all</Link>
      </div>
    </div>
  );
}
