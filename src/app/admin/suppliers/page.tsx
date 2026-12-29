import Link from "next/link";
import { CheckCircle2, Download, Plug, RefreshCw, Star } from "lucide-react";
import { listSuppliers, supplierFeed, getSettings } from "@/lib/queries";
import { money } from "@/lib/format";
import { importSupplierProductAction, runInventorySyncAction } from "@/app/actions/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Suppliers" };

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<{ imported?: string; synced?: string; error?: string }>;
}) {
  const params = await searchParams;
  const suppliers = listSuppliers();
  const feed = supplierFeed();
  const settings = getSettings();

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Supply chain</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Suppliers & sourcing</h1>
          <p className="mt-1 text-[13px] text-muted">
            {suppliers.length} partners · {suppliers.filter((s) => s.apiStatus === "connected").length} live API connections
          </p>
        </div>
        <form action={runInventorySyncAction}>
          <button type="submit" className="btn btn-dark btn-sm h-10">
            <RefreshCw className="size-3.5" /> Run inventory sync
          </button>
        </form>
      </div>

      {params.imported ? (
        <p className="mt-4 rounded-lg bg-moss-soft px-4 py-2.5 text-[12.5px] text-moss">Product imported and priced with your markup rule.</p>
      ) : null}
      {params.synced ? (
        <p className="mt-4 rounded-lg bg-moss-soft px-4 py-2.5 text-[12.5px] text-moss">Inventory synced from supplier feeds.</p>
      ) : null}
      {params.error === "already-imported" ? (
        <p className="mt-4 rounded-lg bg-[#fbf0dc] px-4 py-2.5 text-[12.5px] text-[#8a5a12]">That item is already in your catalogue.</p>
      ) : null}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {suppliers.map((s) => (
          <div key={s.id} className="admin-card p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[13px] font-medium leading-snug">{s.name}</p>
                <p className="mt-0.5 text-[11px] text-muted">{s.country} · {s.connector}</p>
              </div>
              <span className={`pill ${s.apiStatus === "connected" ? "bg-moss-soft text-moss" : "bg-paper-2 text-muted"}`}>
                {s.apiStatus}
              </span>
            </div>
            <div className="mt-4 flex items-center gap-1 text-[12px]">
              <Star className="size-3.5 fill-current text-[#d9a441]" />
              <span className="font-medium">{s.rating.toFixed(1)}</span>
              <span className="text-muted">rating</span>
            </div>
            <dl className="mt-4 space-y-2 text-[12px]">
              <div className="flex justify-between"><dt className="text-muted">Reliability</dt><dd className="tabular">{s.reliability}%</dd></div>
              <div className="h-1 overflow-hidden rounded-full bg-paper-2">
                <div className="h-full rounded-full bg-moss" style={{ width: `${s.reliability}%` }} />
              </div>
              <div className="flex justify-between"><dt className="text-muted">Lead time</dt><dd className="tabular">{s.leadTime} days</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Products</dt><dd className="tabular">{s.products}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Revenue</dt><dd className="tabular">{money(s.revenue)}</dd></div>
            </dl>
          </div>
        ))}
      </div>

      <div className="admin-card mt-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <div>
            <p className="text-[13px] font-medium">Supplier catalogue feeds</p>
            <p className="text-[11px] text-muted">
              Import at {settings.defaultMarkup}x cost, rounded to the nearest cent. Adjust per product after import.
            </p>
          </div>
          <span className="pill bg-paper-2 text-muted">{feed.filter((f) => f.importedProductId).length} imported</span>
        </div>
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Item</th>
                <th>Supplier</th>
                <th className="text-right">Cost</th>
                <th className="text-right">MSRP</th>
                <th className="text-right">Your price</th>
                <th className="text-right">Stock</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {feed.map((f) => {
                const price = Math.max(Math.round(f.cost * settings.defaultMarkup), Math.round(f.cost * 1.4));
                return (
                  <tr key={f.id}>
                    <td>
                      <div className="flex items-center gap-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={f.image} alt="" className="size-9 rounded-lg border border-[#e6e4dd] object-cover" />
                        <div>
                          <p className="text-[13px] font-medium">{f.title}</p>
                          <p className="text-[11px] text-muted">{f.category} · {f.externalId}</p>
                        </div>
                      </div>
                    </td>
                    <td className="text-[12px]">{f.supplierName}</td>
                    <td className="text-right tabular text-muted">{money(f.cost)}</td>
                    <td className="text-right tabular text-muted">{money(f.msrp)}</td>
                    <td className="text-right tabular font-medium">{money(price)}</td>
                    <td className="text-right tabular">{f.inventory}</td>
                    <td className="text-right">
                      {f.importedProductId ? (
                        <span className="inline-flex items-center gap-1 text-[11.5px] text-moss">
                          <CheckCircle2 className="size-3.5" /> In catalogue
                        </span>
                      ) : (
                        <form action={importSupplierProductAction}>
                          <input type="hidden" name="supplierProductId" value={f.id} />
                          <button type="submit" className="btn btn-outline btn-sm bg-white">
                            <Download className="size-3.5" /> Import
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="admin-card p-5">
          <p className="flex items-center gap-2 text-[13px] font-medium"><Plug className="size-3.5" /> Connect a live supplier</p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
            Add <code className="rounded bg-paper-2 px-1">CJ_DROPSHIPPING_API_KEY</code> or{" "}
            <code className="rounded bg-paper-2 px-1">ZENDROP_API_KEY</code> to your environment and the connector switches
            from simulation to live ordering — no code changes.
          </p>
          <Link href="/admin/settings" className="mt-3 inline-block text-[12px] font-medium underline underline-offset-4">
            Open settings
          </Link>
        </div>
        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">How routing works</p>
          <ol className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-muted">
            <li>1. A line item is scored by supplier reliability, lead time and cost.</li>
            <li>2. The best-scoring supplier receives the purchase order.</li>
            <li>3. Tracking flows back to the order automatically.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
