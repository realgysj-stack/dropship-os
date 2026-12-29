import { Percent } from "lucide-react";
import { listDiscounts } from "@/lib/queries";
import { money, dateShort } from "@/lib/format";
import { toggleDiscountAction } from "@/app/actions/admin";
import { DiscountForm } from "@/components/discount-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Discounts" };

export default function DiscountsPage() {
  const discounts = listDiscounts();
  const totalRedemptions = discounts.reduce((sum, d) => sum + d.uses, 0);

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Promotions</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Discounts</h1>
        <p className="mt-1 text-[13px] text-muted">{discounts.filter((d) => d.active).length} active · {totalRedemptions} redemptions</p>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="admin-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Rule</th>
                  <th className="text-right">Min spend</th>
                  <th className="text-right">Uses</th>
                  <th>Expires</th>
                  <th className="text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {discounts.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <span className="flex items-center gap-2 font-medium tabular">
                        <Percent className="size-3.5 text-muted" />
                        {d.code}
                      </span>
                    </td>
                    <td className="text-[12.5px]">
                      {d.type === "percent" ? `${d.value}% off` : d.type === "fixed" ? `${money(d.value)} off` : "Free shipping"}
                    </td>
                    <td className="text-right tabular text-muted">{d.minSubtotal ? money(d.minSubtotal) : "—"}</td>
                    <td className="text-right tabular">{d.uses}{d.maxUses ? ` / ${d.maxUses}` : ""}</td>
                    <td className="text-[12px] text-muted">{d.expiresAt ? dateShort(d.expiresAt) : "Never"}</td>
                    <td className="text-right">
                      <form action={toggleDiscountAction} className="inline-flex items-center gap-2">
                        <input type="hidden" name="discountId" value={d.id} />
                        <span className={`pill ${d.active ? "bg-moss-soft text-moss" : "bg-paper-2 text-muted"}`}>
                          {d.active ? "Active" : "Paused"}
                        </span>
                        <button type="submit" className="text-[11.5px] text-muted underline underline-offset-2 hover:text-ink">
                          {d.active ? "Pause" : "Activate"}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <DiscountForm />
      </div>

      <div className="admin-card mt-3 p-5 text-[12px] leading-relaxed text-muted">
        Codes are validated server-side at cart and again at checkout, so an expired or exhausted code can never slip
        through. Try <span className="font-medium text-ink">WELCOME10</span> on the storefront.
      </div>
    </div>
  );
}
