import Link from "next/link";
import { Search } from "lucide-react";
import { listOrders, firstParam } from "@/lib/queries";
import { DEMO_BADGE_CLASS, DEMO_BADGE_TITLE, isDemoEmail } from "@/lib/demo";
import { money, dateTime } from "@/lib/format";
import { StatusPill } from "@/components/status-pill";

export const dynamic = "force-dynamic";
export const metadata = { title: "Orders" };

const TABS = ["all", "pending", "processing", "shipped", "delivered", "cancelled"];

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const params = await searchParams;
  const status = params.status && TABS.includes(params.status) ? params.status : "all";
  const q = firstParam(params.q) ?? "";
  const orders = listOrders({ status, search: q, limit: 120 });
  const revenue = orders.filter((o) => o.status !== "cancelled").reduce((sum, o) => sum + o.total, 0);

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Orders</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">{orders.length} orders</h1>
          <p className="mt-1 text-[13px] text-muted">{money(revenue)} collected across this view (incl. tax & shipping)</p>
        </div>
        <form className="flex items-center gap-2">
          {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={q} placeholder="Order, email or name" className="field h-10 w-56 pl-9 text-[13px]" aria-label="Search orders" />
          </div>
          <button type="submit" className="btn btn-dark btn-sm h-10">Search</button>
        </form>
      </div>

      <div className="mt-5 flex gap-1.5 overflow-x-auto">
        {TABS.map((tab) => (
          <Link
            key={tab}
            href={`/admin/orders${tab === "all" ? "" : `?status=${tab}`}`}
            className={`rounded-full border px-3.5 py-1.5 text-[12px] capitalize transition ${
              status === tab ? "border-ink bg-ink text-white" : "border-[#e6e4dd] bg-white text-muted hover:border-ink hover:text-ink"
            }`}
          >
            {tab}
          </Link>
        ))}
      </div>

      <div className="admin-card mt-4 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Status</th>
                <th>Payment</th>
                <th className="text-right">Items</th>
                <th className="text-right">Total</th>
                <th className="text-right">Placed</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <Link href={`/admin/orders/${o.id}`} className="font-medium tabular hover:text-ember">
                        {o.number}
                      </Link>
                      {isDemoEmail(o.email) ? (
                        <span className={DEMO_BADGE_CLASS} title={DEMO_BADGE_TITLE}>Demo</span>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <p className="text-[13px]">{o.customerName}</p>
                    <p className="text-[11px] text-muted">{o.email}</p>
                  </td>
                  <td><StatusPill status={o.status} /></td>
                  <td><StatusPill status={o.paymentStatus} /></td>
                  <td className="text-right tabular">{o.itemCount}</td>
                  <td className="text-right tabular">{money(o.total)}</td>
                  <td className="text-right text-[12px] text-muted">{dateTime(o.createdAt)}</td>
                </tr>
              ))}
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[13px] text-muted">
                    No orders match that filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
