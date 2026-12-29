import type { Metadata } from "next";
import { ArrowUpRight, Store } from "lucide-react";
import { PLATFORM_NAME } from "@/lib/brand";
import { resolveStorefrontUrl } from "@/lib/storefront-redirect";

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} — console`,
  description: `This server runs the ${PLATFORM_NAME} operations console and API. The shop lives on GitHub Pages.`,
  robots: { index: false, follow: false },
};

/** Read `STOREFRONT_URL` per request so a Render env change needs no rebuild. */
export const dynamic = "force-dynamic";

export default function RootPage() {
  const storefrontUrl = resolveStorefrontUrl(process.env.STOREFRONT_URL);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 py-16 text-center">
      <div className="w-full max-w-lg rounded-[28px] border border-line bg-white/70 p-10 shadow-[0_1px_0_rgba(0,0,0,0.03)]">
        <span className="mx-auto grid size-11 place-items-center rounded-full bg-ember-soft text-ember">
          <Store className="size-5" aria-hidden />
        </span>
        <p className="eyebrow mt-6">{PLATFORM_NAME}</p>
        <h1 className="mt-3 text-[clamp(1.9rem,4vw,2.6rem)] leading-[1.05]">The shop has moved.</h1>
        <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-muted">
          This server runs the operations console and the store API. Browsing, the bag and checkout all live on the
          storefront.
        </p>
        <a href={storefrontUrl} className="btn btn-dark mt-8">
          Visit the shop <ArrowUpRight className="size-4" aria-hidden />
        </a>
        <p className="mt-5 text-[12px] break-all text-muted">{storefrontUrl}</p>
        <p className="mt-8 border-t border-line pt-5 text-[12px] text-muted">
          Staff? <a href="/admin" className="link-underline font-medium text-ink">Open the console</a>
        </p>
      </div>
    </main>
  );
}
