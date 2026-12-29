import type { ReactNode } from "react";
import { AlertTriangle, BookOpen, CheckCircle2, Coins, Compass, CreditCard, Truck } from "lucide-react";
import { getSetupProgress } from "@/lib/queries";
import { ASSUMPTIONS, COSTS, GUIDE_READY, PAYMENT_PROVIDERS, STEPS, SUPPLIERS } from "@/lib/setup";
import { SetupChecklist } from "@/components/setup-checklist";
import { ProfitCalculator } from "@/components/profit-calculator";
import type { CostItem, EconomicsAssumption, PaymentProvider, Source, Supplier } from "@/lib/setup-types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Setup & growth" };

function SourceLinks({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
      <span>Sources:</span>
      {sources.map((source) => (
        <a
          key={source.url}
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
        >
          {source.label}
        </a>
      ))}
    </p>
  );
}

function Section({
  id,
  icon,
  title,
  intro,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className="mt-7">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 text-muted" aria-hidden>
          {icon}
        </span>
        <div>
          <h2 id={`${id}-heading`} className="text-lg font-medium tracking-tight">
            {title}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">{intro}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function ResearchNote({ what }: { what: string }) {
  return (
    <div className="admin-card mt-4 flex items-start gap-3 border-dashed p-5">
      <BookOpen className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-[13px] font-medium">Research in progress</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
          {what} is still being compiled from vendor pricing pages. This section fills in automatically once the
          research lands — nothing here is guessed or placeholder copy.
        </p>
      </div>
    </div>
  );
}

function SupplierCard({ supplier }: { supplier: Supplier }) {
  return (
    <article className="admin-card flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <a
            href={supplier.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[14px] font-medium underline decoration-line-strong underline-offset-2 hover:decoration-ink"
          >
            {supplier.name}
          </a>
          <p className="mt-0.5 text-[11.5px] text-muted">{supplier.bestFor}</p>
        </div>
        <Truck className="size-4 shrink-0 text-muted" aria-hidden />
      </div>

      <dl className="mt-3 space-y-2 text-[12px]">
        <div>
          <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Pricing</dt>
          <dd className="mt-0.5 leading-relaxed">{supplier.pricing}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Shipping</dt>
          <dd className="mt-0.5 leading-relaxed">{supplier.shipping}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Integration</dt>
          <dd className="mt-0.5 leading-relaxed">{supplier.integration}</dd>
        </div>
        {supplier.fees ? (
          <div>
            <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Extra fees</dt>
            <dd className="mt-0.5 leading-relaxed">{supplier.fees}</dd>
          </div>
        ) : null}
        {supplier.freeTier ? (
          <div>
            <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Free tier</dt>
            <dd className="mt-0.5 leading-relaxed">{supplier.freeTier}</dd>
          </div>
        ) : null}
      </dl>

      {supplier.plans && supplier.plans.length > 0 ? (
        <div className="mt-3 rounded-lg bg-paper-2/60 p-3">
          <p className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Plans</p>
          <ul className="mt-1.5 space-y-1 text-[12px]">
            {supplier.plans.map((plan) => (
              <li key={`${supplier.name}-${plan.name}`} className="flex justify-between gap-3">
                <span>
                  {plan.name}
                  {plan.note ? <span className="block text-[11px] text-muted">{plan.note}</span> : null}
                </span>
                <span className="shrink-0 tabular">{plan.price}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {supplier.niches && supplier.niches.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {supplier.niches.map((niche) => (
            <li key={niche} className="pill bg-paper-2 text-muted">
              {niche}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-medium text-moss">Pros</p>
          <ul className="mt-1 space-y-1 text-[11.5px] leading-relaxed text-muted">
            {supplier.pros.map((pro) => (
              <li key={pro}>+ {pro}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-medium text-ember">Cons</p>
          <ul className="mt-1 space-y-1 text-[11.5px] leading-relaxed text-muted">
            {supplier.cons.map((con) => (
              <li key={con}>− {con}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-auto">
        {supplier.apiDocs ? (
          <p className="mt-3 text-[11px]">
            <a
              href={supplier.apiDocs}
              target="_blank"
              rel="noopener noreferrer"
              className="text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              API documentation
            </a>
          </p>
        ) : null}
        <SourceLinks sources={supplier.sources} />
      </div>
    </article>
  );
}

function PaymentCard({ provider }: { provider: PaymentProvider }) {
  return (
    <article className="admin-card p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <a
            href={provider.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[14px] font-medium underline decoration-line-strong underline-offset-2 hover:decoration-ink"
          >
            {provider.name}
          </a>
          <p className="mt-0.5 text-[12px] text-muted">{provider.pricing}</p>
        </div>
        <CreditCard className="size-4 shrink-0 text-muted" aria-hidden />
      </div>

      {provider.fees.length > 0 ? (
        <table className="mt-3 w-full text-[12px]">
          <caption className="sr-only">{provider.name} fee breakdown</caption>
          <tbody>
            {provider.fees.map((fee) => (
              <tr key={`${provider.name}-${fee.label}`} className="border-b border-[#f1efe9] last:border-0">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted">
                  {fee.label}
                  {fee.note ? <span className="block text-[10.5px] text-muted/80">{fee.note}</span> : null}
                </th>
                <td className="py-1.5 text-right tabular">{fee.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <dl className="mt-3 space-y-2 text-[12px]">
        <div>
          <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Payouts</dt>
          <dd className="mt-0.5 leading-relaxed">{provider.payout}</dd>
        </div>
        <div>
          <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">Availability</dt>
          <dd className="mt-0.5 leading-relaxed">{provider.availability}</dd>
        </div>
        {provider.requirements.length > 0 ? (
          <div>
            <dt className="text-[10.5px] uppercase tracking-[0.08em] text-muted">To activate</dt>
            <dd className="mt-0.5">
              <ul className="space-y-0.5 leading-relaxed">
                {provider.requirements.map((item) => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
      </dl>

      {provider.risks.length > 0 ? (
        <div className="mt-3 rounded-lg bg-[#fbf0dc] p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#8a5a12]">
            <AlertTriangle className="size-3.5" aria-hidden />
            Before you launch
          </p>
          <ul className="mt-1.5 space-y-1 text-[11.5px] leading-relaxed text-[#8a5a12]">
            {provider.risks.map((risk) => (
              <li key={risk}>• {risk}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <SourceLinks sources={provider.sources} />
    </article>
  );
}

function CostsTable({ costs }: { costs: CostItem[] }) {
  return (
    <div className="admin-card mt-4 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="data">
          <caption className="sr-only">Recurring and per-order costs to budget for</caption>
          <thead>
            <tr>
              <th>Cost</th>
              <th className="text-right">Amount</th>
              <th>Cadence</th>
              <th>Notes & sources</th>
            </tr>
          </thead>
          <tbody>
            {costs.map((cost) => (
              <tr key={`${cost.label}-${cost.cadence}`}>
                <td className="text-[12.5px] font-medium">{cost.label}</td>
                <td className="whitespace-nowrap text-right tabular">{cost.amount}</td>
                <td className="whitespace-nowrap text-[12px] text-muted">{cost.cadence}</td>
                <td className="min-w-[220px] text-[12px]">
                  {cost.note ? <p className="leading-relaxed text-muted">{cost.note}</p> : null}
                  <SourceLinks sources={cost.sources} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AssumptionsTable({ assumptions }: { assumptions: EconomicsAssumption[] }) {
  return (
    <div className="admin-card mt-4 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="data">
          <caption className="sr-only">Benchmark assumptions behind the profit calculator</caption>
          <thead>
            <tr>
              <th>Assumption</th>
              <th>Typical value</th>
              <th>Why it matters & sources</th>
            </tr>
          </thead>
          <tbody>
            {assumptions.map((item) => (
              <tr key={item.label}>
                <td className="text-[12.5px] font-medium">{item.label}</td>
                <td className="whitespace-nowrap tabular">{item.value}</td>
                <td className="min-w-[240px] text-[12px]">
                  {item.note ? <p className="leading-relaxed text-muted">{item.note}</p> : null}
                  <SourceLinks sources={item.sources} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function SetupPage() {
  const stored = new Set(getSetupProgress());
  const completed = STEPS.filter((step) => stored.has(step.id)).map((step) => step.id);
  const doneCount = completed.length;
  const total = STEPS.length;

  const coverage = [
    { label: "Launch steps", value: total, hint: "researched tasks" },
    { label: "Suppliers", value: SUPPLIERS.length, hint: "compared on price and fit" },
    { label: "Payment providers", value: PAYMENT_PROVIDERS.length, hint: "with published rates" },
    { label: "Cost lines", value: COSTS.length, hint: "budgeted before launch" },
  ];

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Launch guide</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Setup &amp; growth</h1>
        <p className="mt-1 text-[13px] text-muted">
          Everything between &ldquo;I have a product idea&rdquo; and &ldquo;orders are profitable&rdquo; — researched,
          priced and checked.
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e6e4dd] bg-white px-4 py-3">
        <p className="text-[12px] leading-relaxed text-muted">
          Ready to put real keys in? Connect payments, a supplier, email and the assistant in one place, or follow the walkthrough.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href="/admin/integrations" className="btn btn-dark btn-sm">Add API keys &amp; links</a>
          <a href="/admin/guide" className="btn btn-outline btn-sm">Open the tutorial</a>
        </div>
      </div>

      <section aria-labelledby="readiness-heading" className="admin-card mt-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 id="readiness-heading" className="flex items-center gap-2 text-[13px] font-medium">
              <Compass className="size-4 text-muted" aria-hidden />
              Readiness
            </h2>
            <p className="mt-1 text-[12.5px] text-muted">
              {total === 0
                ? "The launch checklist is still being researched."
                : doneCount === total
                  ? "Every checklist step is done. Keep the calculator assumptions current as costs move."
                  : `${total - doneCount} step${total - doneCount === 1 ? "" : "s"} left before you can call this launched.`}
            </p>
          </div>
          <p className="text-[26px] font-medium leading-none tracking-tight tabular">
            {doneCount}
            <span className="text-[15px] text-muted">/{total} done</span>
          </p>
        </div>

        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-paper-2"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total || 1}
          aria-valuenow={doneCount}
          aria-label="Setup checklist progress"
        >
          <div
            className="h-full rounded-full bg-moss transition-[width] duration-300"
            style={{ width: `${total ? (doneCount / total) * 100 : 0}%` }}
          />
        </div>

        <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {coverage.map((item) => (
            <div key={item.label} className="rounded-xl border border-[#e6e4dd] bg-[#fbfaf7] p-3.5">
              <dt className="text-[11px] uppercase tracking-[0.08em] text-muted">{item.label}</dt>
              <dd className="mt-1 text-[20px] font-medium leading-none tabular">{item.value}</dd>
              <p className="mt-1 text-[11px] text-muted">{item.hint}</p>
            </div>
          ))}
        </dl>

        {!GUIDE_READY ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-dashed border-line-strong bg-white p-4">
            <BookOpen className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            <div>
              <p className="text-[12.5px] font-medium">Some research is still landing</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                Supplier, payment, cost and checklist research is written by separate teams and lands here as it is
                verified. Empty sections say so instead of inventing numbers.
              </p>
            </div>
          </div>
        ) : (
          <p className="mt-4 flex items-center gap-1.5 text-[12px] text-moss">
            <CheckCircle2 className="size-3.5" aria-hidden />
            Supplier, payment, cost and checklist research is complete.
          </p>
        )}
      </section>

      <Section
        id="checklist"
        icon={<CheckCircle2 className="size-4" />}
        title="Step-by-step checklist"
        intro="Tick each step as you finish it. Progress is saved to this store's settings."
      >
        {STEPS.length === 0 ? (
          <ResearchNote what="The launch checklist" />
        ) : (
          <SetupChecklist steps={STEPS} completed={completed} />
        )}
      </Section>

      <Section
        id="suppliers"
        icon={<Truck className="size-4" />}
        title="Supplier comparison"
        intro="Sourcing platforms compared on published pricing, shipping model and store integration."
      >
        {SUPPLIERS.length === 0 ? (
          <ResearchNote what="The supplier comparison" />
        ) : (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {SUPPLIERS.map((supplier) => (
              <SupplierCard key={supplier.name} supplier={supplier} />
            ))}
          </div>
        )}
      </Section>

      <Section
        id="payments"
        icon={<CreditCard className="size-4" />}
        title="Payment providers"
        intro="Rates, payout timing and the checks that hold up a live account."
      >
        {PAYMENT_PROVIDERS.length === 0 ? (
          <ResearchNote what="The payment provider comparison" />
        ) : (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {PAYMENT_PROVIDERS.map((provider) => (
              <PaymentCard key={provider.name} provider={provider} />
            ))}
          </div>
        )}
      </Section>

      <Section
        id="costs"
        icon={<Coins className="size-4" />}
        title="Cost budget"
        intro="What the stack costs before you make a sale, and what each order costs after."
      >
        {COSTS.length === 0 ? <ResearchNote what="The cost budget" /> : <CostsTable costs={COSTS} />}
      </Section>

      <Section
        id="calculator"
        icon={<Compass className="size-4" />}
        title="Profit calculator"
        intro="Test a product's unit economics before you buy stock or switch on ads."
      >
        <ProfitCalculator />
      </Section>

      <Section
        id="advanced"
        icon={<BookOpen className="size-4" />}
        title="Advanced notes"
        intro="Benchmarks, cash-flow traps and the parts of this app that are still stubbed."
      >
        {ASSUMPTIONS.length > 0 ? (
          <>
            <h3 className="mt-5 text-[13px] font-medium">Benchmark assumptions</h3>
            <AssumptionsTable assumptions={ASSUMPTIONS} />
          </>
        ) : (
          <ResearchNote what="The benchmark assumptions table" />
        )}

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">Cash flow before profit</p>
            <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-muted">
              <li>• Payment processors hold funds for days, while suppliers charge cards immediately. Budget working capital for at least one payout cycle.</li>
              <li>• Refunds and chargebacks can land weeks after a sale. Keep a reserve rather than reinvesting every payout.</li>
              <li>• Ad platforms bill continuously; a campaign that looks profitable monthly can still drain cash weekly.</li>
            </ul>
          </div>
          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">What is stubbed in this app</p>
            <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-muted">
              <li>• Checkout runs in labelled demo mode until Stripe keys are set and the payment intent is wired into the order action.</li>
              <li>• No supplier connector is implemented: catalogue import and inventory sync read the local database.</li>
              <li>• No transactional email is sent yet, so order confirmations and tracking updates need a provider wired in.</li>
              <li>• SQLite needs a persistent volume in production; move to Postgres before running multiple instances.</li>
            </ul>
          </div>
          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">Test the numbers, not the dashboard</p>
            <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-muted">
              <li>• Place a real low-value order end to end before spending on traffic. Confirm the charge, the supplier order and the confirmation email.</li>
              <li>• Check the refund path, including who pays return shipping, before your first refund request arrives.</li>
              <li>• Re-run the calculator with actual supplier invoices and ad spend after two weeks; early estimates drift.</li>
            </ul>
          </div>
          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">Compliance basics</p>
            <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-muted">
              <li>• Sales tax, VAT and import duties depend on where you and your customers are. The store's tax rate is a single flat setting, not a tax engine.</li>
              <li>• Supplier lead times are part of your delivery promise. Publish realistic windows or expect chargebacks.</li>
              <li>• Policy pages in this store are realistic templates, not legal advice. Have them reviewed for your jurisdiction.</li>
            </ul>
          </div>
        </div>
      </Section>
    </div>
  );
}
