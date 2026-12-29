import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { LoginForm } from "@/components/login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect("/admin");

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1400&q=80"
          alt=""
          className="absolute inset-0 size-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <Link href="/" className="display text-2xl">Northwind<span className="text-ember">.</span></Link>
          <div>
            <p className="eyebrow text-white/60">Operations console</p>
            <p className="mt-4 max-w-sm text-[26px] leading-tight">
              Every order, supplier and margin — in one calm interface.
            </p>
            <p className="mt-4 max-w-sm text-sm text-white/60">
              Automated routing sends each line item to the best supplier. You just watch the dashboard move.
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-sm">
          <div className="lg:hidden">
            <Link href="/" className="display text-2xl">Northwind<span className="text-ember">.</span></Link>
          </div>
          <h1 className="mt-8 text-3xl lg:mt-0">Sign in</h1>
          <p className="mt-2 text-sm text-muted">Sign in to manage the store.</p>
          <div className="mt-8">
            <LoginForm />
          </div>
          {process.env.NODE_ENV !== "production" ? (
            <div className="mt-6 rounded-xl border border-dashed border-line-strong bg-paper-2 p-4 text-[12px] leading-relaxed text-muted">
              <p className="font-medium text-ink">Local demo credentials</p>
              <p className="mt-1 tabular">admin@northwindsupply.com</p>
              <p className="tabular">ChangeMe123!</p>
              <p className="mt-2">Set ADMIN_EMAIL and ADMIN_PASSWORD in your environment before deploying.</p>
            </div>
          ) : null}
          <Link href="/" className="mt-8 inline-block text-[13px] text-muted hover:text-ink">
            ← Back to storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
