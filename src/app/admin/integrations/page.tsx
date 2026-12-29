import Link from "next/link";
import { AlertTriangle, ArrowRight, BookOpen, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { getIntegrationRecord, encryptionInfo, listIntegrationRecords, toIntegrationView } from "@/lib/integrations/store";
import { REGISTRY } from "@/lib/integrations/registry";
import { CATEGORY_LABELS, CATEGORY_ORDER, type IntegrationCategory } from "@/lib/integrations/types";
import { IntegrationCard } from "@/components/integrations/integration-card";
import { isModelConfigured } from "@/lib/assistant";

export const dynamic = "force-dynamic";
export const metadata = { title: "Integrations" };

const CATEGORY_BLURB: Record<IntegrationCategory, string> = {
  payments: "Take real money. Until a processor is connected and tested, checkout records orders without charging a card.",
  suppliers: "Send purchase orders and pull stock. Keys here let the app talk to a supplier's own API.",
  email: "Order confirmations, tracking updates and support replies. Without this, no email leaves the app.",
  ai: "A live language model for the storefront assistant. Without it, the assistant answers from rules only.",
  storage: "Where product photography lives once you upload files rather than pasting URLs.",
  analytics: "Measurement IDs and pixels. These are public identifiers, not secrets.",
  links: "Your domain, shop links and social profiles. These are shown to shoppers and used in metadata.",
};

export default function IntegrationsPage() {
  const records = listIntegrationRecords();
  const encryption = encryptionInfo();
  const views = new Map(REGISTRY.map((definition) => [definition.id, toIntegrationView(definition, records.get(definition.id) ?? null)]));

  const connected = REGISTRY.filter((definition) => views.get(definition.id)?.status === "connected").length;
  const savedCount = REGISTRY.filter((definition) => records.has(definition.id)).length;
  const essential = REGISTRY.filter((definition) => definition.essential);
  const essentialReady = essential.filter((definition) => views.get(definition.id)?.status === "connected").length;
  const modelReady = isModelConfigured();

  const byCategory = CATEGORY_ORDER.map((category) => ({
    category,
    items: REGISTRY.filter((definition) => definition.category === category),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Configuration</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Integrations</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">
            Add the keys and links this store runs on. Every key is encrypted before it is stored, never shown again in full, and
            tested with a read-only call to the vendor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/guide" className="btn btn-dark btn-sm h-10">
            <BookOpen className="size-3.5" /> Watch the setup tutorial
          </Link>
          <Link href="/admin/setup" className="btn btn-outline btn-sm h-10">
            Launch checklist <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="admin-card p-4">
          <p className="text-[11px] uppercase tracking-[0.16em] text-muted">Connected &amp; verified</p>
          <p className="mt-1.5 text-2xl font-medium tabular">{connected}</p>
          <p className="mt-0.5 text-[11.5px] text-muted">of {REGISTRY.length} available</p>
        </div>
        <div className="admin-card p-4">
          <p className="text-[11px] uppercase tracking-[0.16em] text-muted">Saved but unverified</p>
          <p className="mt-1.5 text-2xl font-medium tabular">{Math.max(0, savedCount - connected)}</p>
          <p className="mt-0.5 text-[11.5px] text-muted">Run a connection test</p>
        </div>
        <div className="admin-card p-4">
          <p className="text-[11px] uppercase tracking-[0.16em] text-muted">Launch critical</p>
          <p className="mt-1.5 text-2xl font-medium tabular">
            {essentialReady}/{essential.length}
          </p>
          <p className="mt-0.5 text-[11.5px] text-muted">Payments, supplier, email, assistant</p>
        </div>
        <div className="admin-card p-4">
          <p className="text-[11px] uppercase tracking-[0.16em] text-muted">Assistant model</p>
          <p className="mt-1.5 text-2xl font-medium">{modelReady ? "Live" : "Rules only"}</p>
          <p className="mt-0.5 text-[11.5px] text-muted">{modelReady ? "Answers are model-assisted" : "Add an OpenAI-compatible key"}</p>
        </div>
      </div>

      {essentialReady < essential.length ? (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[#e8d9b8] bg-[#fdf6e7] px-4 py-3 text-[12px] leading-relaxed text-[#7a5310]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>
            {essential.length - essentialReady} launch-critical {essential.length - essentialReady === 1 ? "integration is" : "integrations are"} not verified yet:
            {" "}
            {essential
              .filter((definition) => views.get(definition.id)?.status !== "connected")
              .map((definition) => definition.name)
              .join(", ")}
            . Checkout does not charge a card until a payment processor is connected, and demo data stays seeded until you replace it.
          </p>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-start gap-3 rounded-xl border border-[#e6e4dd] bg-white px-4 py-3 text-[11.5px] leading-relaxed text-muted">
        <Lock className="mt-0.5 size-4 shrink-0 text-moss" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">
            {encryption.strong ? "Secrets encrypted with a deployment key" : "Secrets encrypted with a local key"}
          </p>
          <p className="mt-0.5">
            {encryption.source === "env"
              ? "INTEGRATION_ENCRYPTION_KEY is set, so stored secrets survive redeploys and stay unreadable without that variable."
              : encryption.source === "admin-password"
                ? "The key is derived from ADMIN_PASSWORD. Stored secrets survive restarts but become unreadable if that password changes, so set INTEGRATION_ENCRYPTION_KEY before launch."
                : "No INTEGRATION_ENCRYPTION_KEY or ADMIN_PASSWORD is set, so the encryption key lives in the database beside the ciphertext. That only protects against casual inspection. Set INTEGRATION_ENCRYPTION_KEY for real protection."}
          </p>
          <p className="mt-1">
            Render's free tier has no persistent disk, so the database — including saved keys — resets on every deploy. For keys you
            cannot afford to lose, set the environment variables listed on each card instead.
          </p>
        </div>
        <ShieldCheck className="mt-0.5 hidden size-4 shrink-0 text-moss sm:block" />
      </div>

      <nav aria-label="Integration categories" className="mt-6 flex flex-wrap gap-2">
        {byCategory.map(({ category, items }) => (
          <a
            key={category}
            href={`#category-${category}`}
            className="rounded-full border border-line bg-white px-3 py-1.5 text-[11.5px] text-muted transition hover:border-line-strong hover:text-ink"
          >
            {CATEGORY_LABELS[category]} <span className="text-[10px] text-muted/70">{items.length}</span>
          </a>
        ))}
      </nav>

      {byCategory.map(({ category, items }) => (
        <section key={category} id={`category-${category}`} className="mt-7 scroll-mt-20" aria-labelledby={`heading-${category}`}>
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-1 size-4 text-muted" aria-hidden />
            <div>
              <h2 id={`heading-${category}`} className="text-lg font-medium tracking-tight">
                {CATEGORY_LABELS[category]}
              </h2>
              <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-muted">{CATEGORY_BLURB[category]}</p>
            </div>
          </div>
          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            {items.map((definition) => (
              <IntegrationCard
                key={definition.id}
                definition={definition}
                view={views.get(definition.id) ?? toIntegrationView(definition, getIntegrationRecord(definition.id))}
              />
            ))}
          </div>
        </section>
      ))}

      <p className="mt-8 max-w-2xl text-[11.5px] leading-relaxed text-muted">
        Connection tests are read-only: they list account data or fetch a URL, and never create a charge, send an email or place a
        supplier order. Supplier prices and vendor fees change, so re-check the vendor page before you commit to a plan.
      </p>
    </div>
  );
}
