import Link from "next/link";
import { Store as StoreIcon } from "lucide-react";
import { db } from "@/lib/db";
import { listAllListings, listStores, storeCode, productCode } from "@/lib/stores";
import { money } from "@/lib/format";
import { resolveStorefrontUrl } from "@/lib/storefront-redirect";
import { toggleListingAction } from "@/app/actions/stores";
import { ListingForm } from "@/components/store-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stores" };

export default function StoresPage() {
  const stores = listStores();
  const merchants = stores.filter((s) => !s.isMaster);
  const catalogue = db()
    .prepare("SELECT id, title, price_cents FROM products WHERE status = 'active' ORDER BY title ASC LIMIT 200")
    .all() as { id: number; title: string; price_cents: number }[];
  const catalogueCount = (
    db().prepare("SELECT COUNT(*) AS n FROM products WHERE status = 'active'").get() as { n: number }
  ).n;
  // One query for every store's listings; the page must not run a query per store.
  const listingsByStore = new Map<number, ReturnType<typeof listAllListings>>();
  for (const listing of listAllListings()) {
    const bucket = listingsByStore.get(listing.storeId);
    if (bucket) bucket.push(listing);
    else listingsByStore.set(listing.storeId, [listing]);
  }
  const storefrontUrl = resolveStorefrontUrl(process.env.STOREFRONT_URL);

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Distribution</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Stores</h1>
        <p className="mt-1 text-[13px] text-muted">
          {stores.length} store{stores.length === 1 ? "" : "s"} · {merchants.length} merchant
          {merchants.length === 1 ? "" : "s"} reselling one central catalogue
        </p>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-3">
          {stores.map((store) => {
            const listings = store.isMaster ? [] : (listingsByStore.get(store.id) ?? []);
            const sold = store.isMaster ? catalogueCount : listings.length;
            return (
              <div key={store.id} className="admin-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/5 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-black/5">
                      <StoreIcon size={15} />
                    </span>
                    <div>
                      <p className="text-[14px] font-medium">
                        {store.name}
                        {store.isMaster && (
                          <span className="ml-2 text-[10px] uppercase tracking-wider text-muted">Master</span>
                        )}
                      </p>
                      <p className="text-[11px] text-muted">
                        {storeCode(store)} · {sold} product{sold === 1 ? "" : "s"} · ?store={store.slug}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`${storefrontUrl}/?store=${encodeURIComponent(store.slug)}`}
                    className="text-[12px] underline decoration-black/20 underline-offset-4"
                  >
                    View storefront
                  </Link>
                </div>
                {store.isMaster ? (
                  <p className="px-4 py-3 text-[12px] text-muted">
                    Owns the catalogue, inventory and fulfilment. Sells every product directly at catalogue price.
                  </p>
                ) : listings.length === 0 ? (
                  <p className="px-4 py-3 text-[12px] text-muted">No products distributed to this store yet.</p>
                ) : (
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Code</th>
                        <th className="text-right">Retail</th>
                        <th className="text-right">Catalogue</th>
                        <th className="text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {listings.map((l) => (
                        <tr key={l.id}>
                          <td>{l.title}</td>
                          <td className="tabular text-muted">{productCode(l.productId)}</td>
                          <td className="text-right tabular">{money(l.price)}</td>
                          <td className="text-right tabular text-muted">{money(l.masterPrice)}</td>
                          <td className="text-right">
                            <form action={toggleListingAction}>
                              <input type="hidden" name="listingId" value={l.id} />
                              <input type="hidden" name="visible" value={l.visible ? "false" : "true"} />
                              <button
                                type="submit"
                                className="text-[12px] underline decoration-black/20 underline-offset-4"
                              >
                                {l.visible ? "Hide" : "Publish"}
                              </button>
                            </form>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>

        <div className="admin-card self-start divide-y divide-black/5">
          <ListingForm
            stores={merchants.map((s) => ({ id: s.id, name: s.name }))}
            products={catalogue.map((p) => ({ id: p.id, title: p.title }))}
          />
          <div className="p-4">
            <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Self-serve</p>
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              Shops are opened by merchants themselves on the storefront, not here. Each one pays its licence
              before it can sell, and its workshop analytics stay private to the merchant account.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
