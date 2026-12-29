import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-3 text-[clamp(2.4rem,6vw,4rem)] leading-none">This page shipped elsewhere.</h1>
      <p className="mt-3 max-w-sm text-sm text-muted">
        The link may be old, or the product may have sold out and been retired.
      </p>
      <div className="mt-8 flex gap-3">
        <Link href="/" className="btn btn-dark">Back home</Link>
        <Link href="/products" className="btn btn-outline">Shop all</Link>
      </div>
    </div>
  );
}
