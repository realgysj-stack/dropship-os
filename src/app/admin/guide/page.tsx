import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCircle2, FlaskConical, PlayCircle } from "lucide-react";
import type { IntegrationCategory } from "@/lib/integrations/types";
import { REGISTRY } from "@/lib/integrations/registry";
import { WalkthroughPlayer } from "@/components/tutorial/walkthrough-player";
import { IntegrationGuide } from "@/components/tutorial/integration-guide";

export const metadata = { title: "Launch tutorial" };

function vendorFor(category: IntegrationCategory): string | undefined {
  const inCategory = REGISTRY.filter((item) => item.category === category);
  const chosen = inCategory.find((item) => item.essential) ?? inCategory[0];
  return chosen?.name;
}

const acceptanceChecks = [
  {
    area: "Payments, in test mode",
    detail:
      "Save test-mode keys, press the payments test button, then place one test-mode order. It should reach the orders list with the payment recorded against it.",
  },
  {
    area: "A supplier sample order",
    detail:
      "Send a single sample order to your supplier and watch its status come back into the store. One order is enough to prove the connection.",
  },
  {
    area: "Email test send",
    detail:
      "Send the provider's test email to your own address. It should arrive in the inbox, not in spam, and show your shop's name as the sender.",
  },
  {
    area: "One assistant question",
    detail:
      "Ask the assistant something a customer would ask about a real product in your catalogue. The answer should be correct and on-topic.",
  },
];

const failureRows = [
  {
    symptom: "The key is rejected the moment you save it",
    cause: "Wrong key type — a publishable or public key pasted where a secret key belongs.",
    look: "Compare the start of the key with the prefix shown on the field.",
  },
  {
    symptom: "The test passes, but nothing happens on a real order",
    cause: "Test keys are still saved. Live and test keys are different values.",
    look: "The key prefix, and whether the account is in live mode.",
  },
  {
    symptom: "Webhook events never arrive, or signatures fail",
    cause: "The webhook signing secret does not match the endpoint it was issued for.",
    look: "Re-copy the signing secret from the vendor dashboard into the same card.",
  },
  {
    symptom: "The provider says your region or country is unsupported",
    cause: "Your business address, bank account or shipping destination is outside the regions the vendor serves.",
    look: "The vendor's supported-countries page before you sign up.",
  },
  {
    symptom: "The dashboard works, but every API test fails",
    cause: "The account is unpaid or unverified, so API access stays restricted.",
    look: "Billing and identity verification in the vendor dashboard.",
  },
];

export default function LaunchTutorialPage() {
  const vendors = {
    payments: vendorFor("payments"),
    suppliers: vendorFor("suppliers"),
    email: vendorFor("email"),
    ai: vendorFor("ai"),
  };

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Launch guide</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Launch tutorial</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            A short walkthrough of every connection your store needs, then the exact checks to run before you take a
            real order. Nothing here is ticked off for you — you decide when it is done.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/setup" className="btn btn-outline btn-sm bg-white">
            Setup &amp; growth
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
          <Link href="/admin/integrations" className="btn btn-dark btn-sm">
            Open integrations
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      <section aria-labelledby="walkthrough-heading" className="mt-6">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 text-muted" aria-hidden>
            <PlayCircle className="size-4" />
          </span>
          <div>
            <h2 id="walkthrough-heading" className="text-lg font-medium tracking-tight">
              Watch the walkthrough
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Six chapters, about four seconds each. Pause, replay or jump to the step you are stuck on.
            </p>
          </div>
        </div>
        <WalkthroughPlayer vendors={vendors} />
      </section>

      <section aria-labelledby="integrations-heading" className="mt-8">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 text-muted" aria-hidden>
            <CheckCircle2 className="size-4" />
          </span>
          <div>
            <h2 id="integrations-heading" className="text-lg font-medium tracking-tight">
              Connect each integration
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Every service your store can connect, grouped by what it does. Open one to see its steps, the fields it
              needs and the traps to avoid.
            </p>
          </div>
        </div>
        <IntegrationGuide items={REGISTRY} />
      </section>

      <section aria-labelledby="test-heading" className="mt-8">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 text-muted" aria-hidden>
            <FlaskConical className="size-4" />
          </span>
          <div>
            <h2 id="test-heading" className="text-lg font-medium tracking-tight">
              Test it before you launch
            </h2>
            <p className="mt-0.5 max-w-2xl text-[13px] leading-relaxed text-muted">
              These are manual checks you run once. The store&apos;s own test buttons only make read-only calls — they
              never create a charge, send an email or place a supplier order.
            </p>
          </div>
        </div>

        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {acceptanceChecks.map((check) => (
            <li key={check.area} className="admin-card p-4 sm:p-5">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-moss" aria-hidden />
                <div>
                  <h3 className="text-[13px] font-medium">{check.area}</h3>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{check.detail}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="admin-card mt-4 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#efede7] px-4 py-3 sm:px-5">
            <AlertTriangle className="size-4 text-[#8a5a12]" aria-hidden />
            <h3 className="text-[13px] font-medium">If it fails</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="data">
              <caption className="sr-only">
                Common connection failures, their likely cause, and what to check first
              </caption>
              <thead>
                <tr>
                  <th scope="col">What you see</th>
                  <th scope="col">Likely cause</th>
                  <th scope="col">Check first</th>
                </tr>
              </thead>
              <tbody>
                {failureRows.map((row) => (
                  <tr key={row.symptom}>
                    <td className="text-[12.5px] font-medium">{row.symptom}</td>
                    <td className="text-[12.5px] text-muted">{row.cause}</td>
                    <td className="text-[12.5px] text-muted">{row.look}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className="mt-3 text-[12px] leading-relaxed text-muted">
          Fix failures in that order: payments first, then one supplier, then email. Everything else can wait until
          those three report back connected.
        </p>
      </section>
    </div>
  );
}
