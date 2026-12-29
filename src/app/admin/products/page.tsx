import Link from "next/link";
import { PackagePlus, Search } from "lucide-react";
import { adminProducts, getSettings, listSuppliers } from "@/lib/queries";
import { money, marginPercent } from "@/lib/format";
import { StatusPill } from "@/components/status-pill";

export const dynamic = "force-dynamic";
export const metadata = { title: "Products" };

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const products = adminProducts(q);
  const suppliers = listSuppliers();
  const lowStockThreshold = getSettings().lowStockThreshold;
  const lowStock = products.filter((p) => p.inventory < lowStockThreshold && p.status === "active").length;

  return (
    <div className="px-5 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Catalogue</p>
          <h1 className="mt-1.5 text-2xl font-medium tracking-tight">{products.length} products</h1>
          <p className="mt-1 text-[13px] text-muted">
            {suppliers.length} suppliers connected · {lowStock} items near reorder point
          </p>
        </div>
        <div className="flex items-center gap-2">
          <form className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
              <input name="q" defaultValue={q ?? ""} placeholder="Search catalogue" className="field h-10 w-48 pl-9 text-[13px]" aria-label="Search products" />
            </div>
            <button type="submit" className="btn btn-outline btn-sm h-10 bg-white">Search</button>
          </form>
          <Link href="/admin/products/new" className="btn btn-dark btn-sm h-10">
            <PackagePlus className="size-3.5" /> New product
          </Link>
        </div>
      </div>

      <div className="admin-card mt-5 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data">
            <thead>
              <tr>
                <th>Product</th>
                <th>Supplier</th>
                <th className="text-right">Price</th>
                <th className="text-right">Cost</th>
                <th className="text-right">Margin</th>
                <th className="text-right">Stock</th>
                <th className="text-right">Sold</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.hero} alt="" className="size-10 rounded-lg border border-[#e6e4dd] object-cover" />
                      <div>
                        <Link href={`/admin/products/${p.id}`} className="text-[13px] font-medium hover:text-ember">
                          {p.title}
                        </Link>
                        <p className="text-[11px] text-muted">{p.category} · {p.variants.length} variants</p>
                      </div>
                    </div>
                  </td>
                  <td className="text-[12px]">{p.supplierName ?? "—"}</td>
                  <td className="text-right tabular">{money(p.price)}</td>
                  <td className="text-right tabular text-muted">{money(p.cost)}</td>
                  <td className="text-right tabular">{marginPercent(p.price, p.cost).toFixed(0)}%</td>
                  <td className="text-right">
                    <span className={`tabular ${p.inventory < lowStockThreshold ? "font-medium text-ember" : ""}`}>{p.inventory}</span>
                  </td>
                  <td className="text-right tabular text-muted">{p.unitsSold}</td>
                  <td><StatusPill status={p.status} /></td>
                </tr>
              ))}
              {products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[13px] text-muted">No products match that search.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
