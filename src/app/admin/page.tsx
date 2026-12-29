import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, PackagePlus, RefreshCw, ShoppingBag, Sparkles } from "lucide-react";
import { getDashboard } from "@/lib/queries";
import { db } from "@/lib/db";
import { DEMO_BADGE_CLASS, DEMO_BADGE_TITLE, demoCounts, isDemoEmail, seedingStatus, totalClassifiedRows } from "@/lib/demo";
import { money, percent, dateTime, relativeTime, compact } from "@/lib/format";
import { RevenueChart, StatusDonut } from "@/components/charts";
import { StatusPill } from "@/components/status-pill";
import { runInventorySyncAction } from "@/app/actions/admin";

export const dynamic = "force-dynamic";

function delta(current: number, previous: number): number {
  if (!previous) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

export default function AdminDashboard() {
  const d = getDashboard();
  const demo = demoCounts(db());
  const classifiedRows = totalClassifiedRows(demo);
  const seed = seedingStatus();
  const demoRows = demo.reduce((sum, row) => sum + row.demo, 0);
  const metrics = [
    { label: "Revenue", value: money(d.revenue), change: delta(d.revenue, d.revenuePrev), hint: "last 30 days" },
    { label: "Orders", value: d.orders.toLocaleString(), change: delta(d.orders, d.ordersPrev), hint: `${d.units} units sold` },
    { label: "Average order", value: money(d.aov), change: delta(d.aov, d.aovPrev), hint: "per order" },
    { label: "Gross margin", value: `${d.margin.toFixed(1)}%`, change: null, hint: `${money(d.profit)} profit` },
  ];

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Overview</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Good morning — here&apos;s the pulse.</h1>
          <p className="mt-1 text-[13px] text-muted">
            {d.orders} orders in the last 30 days · {d.fulfilmentRate.toFixed(0)}% fulfilled
          </p>
        </div>
        <div className="flex gap-2">
          <form action={runInventorySyncAction}>
            <button type="submit" className="btn btn-outline btn-sm bg-white">
              <RefreshCw className="size-3.5" /> Sync inventory
            </button>
          </form>
          <Link href="/admin/products/new" className="btn btn-dark btn-sm">
            <PackagePlus className="size-3.5" /> New product
          </Link>
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((m) => (
          <div key={m.label} className="admin-card p-5">
            <p className="text-[12px] font-medium uppercase tracking-[0.1em] text-muted">{m.label}</p>
            <div className="mt-2 flex items-end justify-between gap-2">
              <p className="text-[26px] font-medium leading-none tracking-tight tabular">{m.value}</p>
              {m.change != null ? (
                <span
                  className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular ${
                    m.change >= 0 ? "bg-moss-soft text-moss" : "bg-[#f7e4e1] text-[#a33a26]"
                  }`}
                >
                  {m.change >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
                  {Math.abs(m.change).toFixed(1)}%
                </span>
              ) : null}
            </div>
            <p className="mt-2 text-[11px] text-muted">{m.hint}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 admin-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] font-medium">Demo data</p>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-relaxed text-muted">
              {demoRows > 0
                ? `${demoRows.toLocaleString()} seeded rows sit alongside real activity so a fresh install has something to show. These labels are console-only: customers never see them.`
                : "No seeded rows are in this database. Customers never see demo labels in any case."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/orders?q=example.com" className="pill border border-[#e6e4dd] bg-white text-ink-soft hover:border-ink">
              View demo orders
            </Link>
            <Link href="/admin/customers?q=example.com" className="pill border border-[#e6e4dd] bg-white text-ink-soft hover:border-ink">
              View demo customers
            </Link>
          </div>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {demo.map((row) => (
            <div key={row.table} className="rounded-lg border border-[#e6e4dd] px-3 py-2.5">
              <p className="text-[10.5px] uppercase tracking-[0.1em] text-muted">{row.label}</p>
              <p className="mt-1 text-[15px] font-medium tabular">
                {row.demo.toLocaleString()}
                <span className="text-[11px] font-normal text-muted"> demo of {row.total.toLocaleString()}</span>
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-3 border-t border-[#efede7] pt-3 text-[11.5px] leading-relaxed text-muted sm:grid-cols-2">
          <p>
            <span className="font-medium text-ink">What counts as demo.</span> A row is demo when its email address ends in the
            @example.com domain, the address the seed gives every seeded customer and reuses on their orders. Products and
            suppliers carry no marker in the seed, so they are not counted.
          </p>
          <p>
            <span className="font-medium text-ink">How to clear it.</span> There is no in-app purge. Locally,{" "}
            <code className="rounded bg-paper-2 px-1">npm run db:reset</code> deletes the SQLite file and reseeds it. In
            production, delete the rows whose email ends in @example.com, or start from a clean database.
          </p>
        </div>

        {seed.disabled && seed.reason ? (
          <p className="mt-3 rounded-lg bg-[#fbf0dc] px-3 py-2 text-[11.5px] leading-relaxed text-[#8a5a12]">{seed.reason}</p>
        ) : classifiedRows === 0 ? (
          <p className="mt-3 rounded-lg bg-paper-2 px-3 py-2 text-[11.5px] leading-relaxed text-muted">
            This database has no customer or order rows yet, so every count reads zero because there is nothing to classify.
            A development run seeds the demo store on first boot.
          </p>
        ) : null}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1.65fr_1fr]">
        <div className="admin-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[13px] font-medium">Revenue</p>
              <p className="text-[11px] text-muted">Daily, last 30 days</p>
            </div>
            <p className="text-[13px] tabular text-muted">{money(d.revenue)}</p>
          </div>
          <div className="mt-3">
            <RevenueChart data={d.series.map((s) => ({ label: new Date(s.date + "T00:00:00Z").toLocaleDateString("en-US", { day: "numeric", month: "short" }), value: s.revenue }))} />
          </div>
        </div>

        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Fulfilment mix</p>
          <p className="text-[11px] text-muted">All time</p>
          <div className="mt-5">
            <StatusDonut data={d.statusBreakdown.map((s) => ({ label: s.status, value: s.count }))} />
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1.65fr_1fr]">
        <div className="admin-card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4">
            <p className="text-[13px] font-medium">Recent orders</p>
            <Link href="/admin/orders" className="text-[12px] font-medium text-muted hover:text-ink">
              View all <ArrowRight className="ml-0.5 inline size-3" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Placed</th>
                </tr>
              </thead>
              <tbody>
                {d.recentOrders.map((o) => (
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
                    <td className="text-right tabular">{money(o.total)}</td>
                    <td className="text-right text-[12px] text-muted">{relativeTime(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-3">
          <div className="admin-card p-5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-medium">Top products</p>
              <span className="text-[11px] text-muted">30 days</span>
            </div>
            <ul className="mt-4 space-y-3">
              {d.topProducts.map((p) => (
                <li key={p.id} className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.image} alt="" className="size-9 rounded-lg border border-[#e6e4dd] object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium">{p.title}</p>
                    <p className="text-[11px] text-muted tabular">{p.units} units</p>
                  </div>
                  <p className="text-[12px] tabular">{money(p.revenue)}</p>
                </li>
              ))}
            </ul>
          </div>

          <div className="admin-card p-5">
            <div className="flex items-center gap-2">
              <Sparkles className="size-3.5 text-ember" />
              <p className="text-[13px] font-medium">Activity</p>
            </div>
            <ul className="mt-4 space-y-3">
              {d.events.map((e) => (
                <li key={e.id} className="flex gap-2.5 text-[12px] leading-snug">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-line-strong" />
                  <div>
                    <p className="text-ink-soft">{e.message}</p>
                    <p className="text-[10.5px] text-muted">{relativeTime(e.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Supplier load</p>
          <p className="text-[11px] text-muted">By lifetime revenue</p>
          <ul className="mt-4 space-y-3">
            {d.supplierLoad.map((s) => (
              <li key={s.name} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium">{s.name}</p>
                  <p className="text-[11px] text-muted">{s.country} · ★ {s.rating.toFixed(1)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[12px] tabular">{money(s.revenue)}</p>
                  <p className="text-[10.5px] text-muted">{compact(s.orders)} orders</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="admin-card p-5">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-medium">Low stock</p>
            <Link href="/admin/products" className="text-[11px] text-muted hover:text-ink">Manage</Link>
          </div>
          <ul className="mt-4 space-y-3">
            {d.lowStock.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <Link href={`/admin/products/${p.id}`} className="min-w-0 flex-1 truncate text-[12.5px] hover:text-ember">
                  {p.title}
                </Link>
                <span className={`pill ${p.inventory <= Math.max(0, Math.round(d.lowStockThreshold / 2)) ? "bg-[#f7e4e1] text-[#a33a26]" : "bg-[#fbf0dc] text-[#8a5a12]"}`}>
                  {p.inventory} left
                </span>
              </li>
            ))}
            {d.lowStock.length === 0 ? <li className="text-[12px] text-muted">Everything above reorder point.</li> : null}
          </ul>
        </div>

        <div className="admin-card flex flex-col justify-between p-5">
          <div>
            <p className="text-[13px] font-medium">Quick actions</p>
            <p className="text-[11px] text-muted">Common operations</p>
          </div>
          <div className="mt-4 space-y-2">
            <Link href="/admin/products/new" className="flex items-center justify-between rounded-lg border border-[#e6e4dd] px-3 py-2.5 text-[12.5px] hover:bg-paper">
              Create a product <PackagePlus className="size-3.5 text-muted" />
            </Link>
            <Link href="/admin/suppliers" className="flex items-center justify-between rounded-lg border border-[#e6e4dd] px-3 py-2.5 text-[12.5px] hover:bg-paper">
              Import from a supplier <RefreshCw className="size-3.5 text-muted" />
            </Link>
            <Link href="/admin/orders?status=pending" className="flex items-center justify-between rounded-lg border border-[#e6e4dd] px-3 py-2.5 text-[12.5px] hover:bg-paper">
              Review pending orders <ShoppingBag className="size-3.5 text-muted" />
            </Link>
          </div>
          <p className="mt-4 text-[10.5px] text-muted">Last updated {dateTime(new Date().toISOString().replace("T", " ").slice(0, 19))}</p>
        </div>
      </div>
    </div>
  );
}
