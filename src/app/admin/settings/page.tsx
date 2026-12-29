import { getSettings } from "@/lib/queries";
import { SettingsForm } from "@/components/settings-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default function SettingsPage() {
  const settings = getSettings();

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Configuration</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Store settings</h1>
        <p className="mt-1 text-[13px] text-muted">Pricing rules, automation and store identity</p>
      </div>

      <div className="mt-5 max-w-3xl">
        <SettingsForm settings={settings} />
      </div>

      <div className="mt-3 max-w-3xl rounded-xl border border-[#e6e4dd] bg-white p-5 text-[12px] leading-relaxed text-muted">
        <p className="font-medium text-ink">What still needs connecting</p>
        <ul className="mt-2 space-y-1.5">
          <li>• Stripe keys for live card payments — until then, checkout records orders without charging a card.</li>
          <li>• A supplier API key (CJ, Zendrop, Spocket or AliExpress) to transmit real purchase orders.</li>
          <li>• Resend or SMTP credentials for transactional email and tracking notifications.</li>
          <li>• Object storage for product image uploads — paste URLs for now.</li>
        </ul>
        <p className="mt-3">Each of these is read from environment variables documented in <code className="rounded bg-paper-2 px-1">.env.example</code>.</p>
      </div>

      {process.env.NODE_ENV !== "production" ? (
        <div className="mt-3 max-w-3xl rounded-xl border border-dashed border-line-strong bg-paper-2 p-5 text-[12px] leading-relaxed text-muted">
          <p className="font-medium text-ink">Local development sign-in</p>
          <p className="mt-1 tabular">admin@northwindsupply.com</p>
          <p className="tabular">ChangeMe123!</p>
          <p className="mt-2">
            These credentials only exist in development. Set ADMIN_EMAIL and ADMIN_PASSWORD before deploying; the seed never
            falls back to them in production.
          </p>
        </div>
      ) : null}
    </div>
  );
}
