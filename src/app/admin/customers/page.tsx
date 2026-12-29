import { Search, UserRound } from "lucide-react";
import { listCustomers, firstParam } from "@/lib/queries";
import { DEMO_BADGE_CLASS, DEMO_BADGE_TITLE, isDemoEmail } from "@/lib/demo";
import { money, dateShort } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = firstParam((await searchParams).q);
  const customers = listCustomers(q);
  const totalSpent = customers.reduce((sum, c) => sum + c.spent, 0);
  const repeat = customers.filter((c) => c.orders > 1).length;

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Customers</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">{customers.length} customers</h1>
          <p className="mt-1 text-[13px] text-muted">
            {money(totalSpent)} lifetime value · {repeat} repeat buyers
          </p>
        </div>
        <form className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={q ?? ""} placeholder="Name or email" className="field h-10 w-52 pl-9 text-[13px]" aria-label="Search customers" />
          </div>
          <button type="submit" className="btn btn-dark btn-sm h-10">Search</button>
        </form>
      </div>

      <div className="admin-card mt-5 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Country</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Lifetime spend</th>
                <th className="text-right">Avg order</th>
                <th className="text-right">Last order</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-8 place-items-center rounded-full bg-paper-2 text-[11px] font-semibold">
                        {c.name.slice(0, 1)}
                      </span>
                      <div>
                        <p className="flex items-center gap-1.5 text-[13px] font-medium">
                          {c.name}
                          {isDemoEmail(c.email) ? (
                            <span className={DEMO_BADGE_CLASS} title={DEMO_BADGE_TITLE}>Demo</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-muted">{c.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="text-[12px]">{c.country}</td>
                  <td className="text-right tabular">{c.orders}</td>
                  <td className="text-right tabular">{money(c.spent)}</td>
                  <td className="text-right tabular text-muted">{c.orders ? money(Math.round(c.spent / c.orders)) : "—"}</td>
                  <td className="text-right text-[12px] text-muted">{c.lastOrder ? dateShort(c.lastOrder) : "—"}</td>
                </tr>
              ))}
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center">
                    <UserRound className="mx-auto size-5 text-muted" />
                    <p className="mt-2 text-[13px] text-muted">No customers match that search.</p>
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
