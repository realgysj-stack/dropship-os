import { getAnalytics, getWindowSummary } from "@/lib/queries";
import { money, compact } from "@/lib/format";
import { CategoryBars } from "@/components/charts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const analytics = getAnalytics();
  const recent = getWindowSummary(30);

  const totalRevenue = analytics.months.reduce((sum, m) => sum + m.revenue, 0);
  const totalProfit = analytics.months.reduce((sum, m) => sum + m.profit, 0);
  const bestMonth = [...analytics.months].sort((a, b) => b.revenue - a.revenue)[0];
  const maxMonth = Math.max(...analytics.months.map((m) => m.revenue), 1);
  const totalOrders = analytics.months.reduce((sum, m) => sum + m.orders, 0);

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Analytics</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Performance & margin</h1>
        <p className="mt-1 text-[13px] text-muted">Lifetime view across {analytics.months.length} months of trading</p>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Lifetime revenue", value: money(totalRevenue), hint: `${compact(totalOrders)} orders` },
          { label: "Gross profit", value: money(totalProfit), hint: `${totalRevenue ? ((totalProfit / totalRevenue) * 100).toFixed(1) : "0"}% margin` },
          { label: "Best month", value: bestMonth ? bestMonth.month : "—", hint: bestMonth ? money(bestMonth.revenue) : "" },
          { label: "30-day margin", value: `${recent.margin.toFixed(1)}%`, hint: money(recent.profit) },
        ].map((m) => (
          <div key={m.label} className="admin-card p-5">
            <p className="text-[12px] font-medium uppercase tracking-[0.1em] text-muted">{m.label}</p>
            <p className="mt-2 text-[24px] font-medium leading-none tracking-tight tabular">{m.value}</p>
            <p className="mt-2 text-[11px] text-muted">{m.hint}</p>
          </div>
        ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Revenue by month</p>
          <p className="text-[11px] text-muted">Gross revenue and contribution profit</p>
          <div className="mt-6 flex h-[220px] items-end gap-2">
            {analytics.months.map((m) => (
              <div key={m.month} className="group flex flex-1 flex-col items-center justify-end gap-1">
                <div className="relative flex w-full max-w-[46px] flex-col justify-end gap-0.5" style={{ height: "170px" }}>
                  <div
                    className="w-full rounded-t-md bg-ink/85 transition-all group-hover:bg-ink"
                    style={{ height: `${Math.max(2, (m.revenue / maxMonth) * 100)}%` }}
                    title={`${m.month}: ${money(m.revenue)} revenue`}
                  />
                  <div
                    className="w-full rounded-b-md bg-moss/60"
                    style={{ height: `${Math.max(1, (m.profit / maxMonth) * 100)}%` }}
                    title={`${m.month}: ${money(m.profit)} profit`}
                  />
                </div>
                <span className="text-[10px] text-muted">{m.month.slice(5)}</span>
                <span className="text-[9px] text-muted/70">{m.month.slice(2, 4)}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 flex gap-5 text-[11px] text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink/85" /> Revenue</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-moss/60" /> Profit</span>
          </div>
        </div>

        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Revenue by category</p>
          <p className="text-[11px] text-muted">Lifetime</p>
          <div className="mt-5">
            <CategoryBars data={analytics.byCategory.map((c) => ({ label: c.category, value: c.revenue, hint: `${money(c.revenue)} · ${compact(c.units)}u` }))} />
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Top destinations</p>
          <p className="text-[11px] text-muted">Orders by country</p>
          <ul className="mt-4 space-y-2.5">
            {analytics.byCountry.map((c) => (
              <li key={c.country} className="flex items-center justify-between gap-3 text-[12.5px]">
                <span>{c.country}</span>
                <span className="flex flex-1 items-center gap-2">
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-paper-2">
                    <span
                      className="block h-full rounded-full bg-ink/70"
                      style={{ width: `${(c.orders / Math.max(...analytics.byCountry.map((x) => x.orders), 1)) * 100}%` }}
                    />
                  </span>
                  <span className="w-6 text-right tabular text-muted">{c.orders}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Monthly detail</p>
          <div className="mt-3 overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="text-right">Orders</th>
                  <th className="text-right">Revenue</th>
                  <th className="text-right">Profit</th>
                  <th className="text-right">Margin</th>
                </tr>
              </thead>
              <tbody>
                {[...analytics.months].reverse().map((m) => (
                  <tr key={m.month}>
                    <td className="tabular">{m.month}</td>
                    <td className="text-right tabular">{m.orders}</td>
                    <td className="text-right tabular">{money(m.revenue)}</td>
                    <td className="text-right tabular text-muted">{money(m.profit)}</td>
                    <td className="text-right tabular">{m.revenue ? ((m.profit / m.revenue) * 100).toFixed(0) : 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
