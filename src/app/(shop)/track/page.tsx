import Link from "next/link";
import { ArrowRight, PackageSearch } from "lucide-react";
import { getOrderByNumber, firstParam } from "@/lib/queries";
import { money, dateShort } from "@/lib/format";
import { StatusPill } from "@/components/status-pill";
import { OrderTimeline } from "@/components/order-timeline";

export const dynamic = "force-dynamic";
export const metadata = { title: "Track your order" };

export default async function TrackPage({
  searchParams,
}: {
  searchParams: Promise<{ number?: string; email?: string }>;
}) {
  const params = await searchParams;
  const number = firstParam(params.number)?.trim();
  const email = firstParam(params.email)?.trim();
  const order = number && email ? getOrderByNumber(number, email) : null;
  const searched = Boolean(number && email);

  return (
    <div className="shell max-w-2xl py-16">
      <p className="eyebrow">Order status</p>
      <h1 className="mt-2 text-[clamp(2rem,4vw,3rem)] leading-none">Track your order</h1>
      <p className="mt-3 text-sm text-muted">
        Enter your order number and the email you used at checkout. Order numbers look like NW-10502.
      </p>

      <form className="mt-7 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <input name="number" defaultValue={number} required placeholder="NW-10502" className="field" aria-label="Order number" />
        <input name="email" type="email" defaultValue={email} required placeholder="you@example.com" className="field" aria-label="Email" />
        <button type="submit" className="btn btn-dark">Track</button>
      </form>

      {searched && !order ? (
        <div className="mt-8 rounded-2xl border border-line bg-white p-6 text-center">
          <p className="font-medium">We couldn&apos;t find that order.</p>
          <p className="mt-1 text-[13px] text-muted">Check the order number and email, or contact support and we&apos;ll dig it up.</p>
          <Link href="/policies/contact" className="btn btn-outline btn-sm mt-4">Contact support</Link>
        </div>
      ) : null}

      {order ? (
        <div className="mt-8 rounded-2xl border border-line bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-lg font-medium tabular">{order.number}</p>
              <p className="text-[13px] text-muted">Placed {dateShort(order.createdAt)} · {order.itemCount} items · {money(order.total)}</p>
            </div>
            <StatusPill status={order.status} />
          </div>
          <div className="mt-6 border-t border-line pt-5">
            <OrderTimeline status={order.status} />
          </div>
          {order.trackingNumber ? (
            <p className="mt-5 rounded-xl bg-paper-2 px-4 py-3 text-[13px]">
              <span className="text-muted">{order.carrier}:</span> <span className="font-medium tabular">{order.trackingNumber}</span>
            </p>
          ) : null}
          <Link href={`/order/${order.number}?email=${encodeURIComponent(order.email)}`} className="btn btn-outline btn-sm mt-5">
            View full order <ArrowRight className="size-3.5" />
          </Link>
        </div>
      ) : null}

      {!searched ? (
        <div className="mt-10 flex items-start gap-3 rounded-2xl bg-paper-2 p-5 text-[13px] text-muted">
          <PackageSearch className="mt-0.5 size-4 shrink-0" />
          <p>
            Demo orders are seeded — try <span className="font-medium text-ink">NW-10422</span> with{" "}
            <span className="font-medium text-ink">amelia.hart@example.com</span>.
          </p>
        </div>
      ) : null}
    </div>
  );
}
