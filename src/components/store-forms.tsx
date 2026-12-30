"use client";

import { useActionState } from "react";
import { createListingAction } from "@/app/actions/stores";
import type { FormState } from "@/app/actions/admin";

const empty: FormState = {};

export function ListingForm({
  stores,
  products,
}: {
  stores: { id: number; name: string }[];
  products: { id: number; title: string }[];
}) {
  const [state, action, pending] = useActionState(createListingAction, empty);
  return (
    <form action={action} className="space-y-3 p-4">
      <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Distribute a product</p>
      <div>
        <label className="label" htmlFor="listing-store">Store</label>
        <select id="listing-store" name="storeId" className="input" required defaultValue="">
          <option value="" disabled>Choose a store</option>
          {stores.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        {state.fieldErrors?.storeId && <p className="mt-1 text-[12px] text-red-600">{state.fieldErrors.storeId}</p>}
      </div>
      <div>
        <label className="label" htmlFor="listing-product">Catalogue product</label>
        <select id="listing-product" name="productId" className="input" required defaultValue="">
          <option value="" disabled>Choose a product</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.title}</option>
          ))}
        </select>
        {state.fieldErrors?.productId && <p className="mt-1 text-[12px] text-red-600">{state.fieldErrors.productId}</p>}
      </div>
      <div>
        <label className="label" htmlFor="listing-price">Retail price</label>
        <input id="listing-price" name="price" className="input" inputMode="decimal" placeholder="48.00" required />
        <p className="mt-1 text-[11px] text-muted">Set by the store. Stock and fulfilment stay central.</p>
        {state.fieldErrors?.price && <p className="mt-1 text-[12px] text-red-600">{state.fieldErrors.price}</p>}
      </div>
      {state.error && <p className="text-[12px] text-red-600">{state.error}</p>}
      {state.success && <p className="text-[12px] text-emerald-700">{state.success}</p>}
      <button type="submit" className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Adding..." : "Add to store"}
      </button>
    </form>
  );
}
