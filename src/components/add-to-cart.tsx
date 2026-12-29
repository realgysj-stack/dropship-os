"use client";

import { useState } from "react";
import { Minus, Plus, ShieldCheck, Truck } from "lucide-react";
import type { Product } from "@/lib/types";
import { money } from "@/lib/format";
import { addToCartAction } from "@/app/actions/shop";

export function AddToCart({ product }: { product: Product }) {
  const [variantId, setVariantId] = useState<number | null>(product.variants[0]?.id ?? null);
  const [qty, setQty] = useState(1);

  const selected = product.variants.find((v) => v.id === variantId) ?? null;
  const unitPrice = product.price + (selected?.priceDelta ?? 0);
  const stock = selected ? selected.inventory : product.inventory;
  const soldOut = stock <= 0;
  const maxQty = Math.max(1, Math.min(stock, 20));

  return (
    <form action={addToCartAction} className="space-y-6">
      <input type="hidden" name="productId" value={product.id} />
      <input type="hidden" name="variantId" value={variantId ?? ""} />
      <input type="hidden" name="qty" value={qty} />

      {product.variants.length > 0 ? (
        <div>
          <p className="label">
            Colour — <span className="text-ink normal-case tracking-normal">{selected?.name}</span>
          </p>
          <div className="flex flex-wrap gap-2.5">
            {product.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setVariantId(v.id);
                  setQty(1);
                }}
                aria-pressed={variantId === v.id}
                className={`flex min-h-11 items-center gap-2 rounded-full border px-3.5 py-2.5 text-xs transition ${
                  variantId === v.id ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink"
                }`}
              >
                <span className="size-3.5 rounded-full border border-black/10" style={{ background: v.swatch }} />
                {v.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-full border border-line-strong bg-white">
          <button
            type="button"
            className="grid size-11 place-items-center rounded-l-full text-muted transition hover:text-ink disabled:opacity-40"
            onClick={() => setQty((q) => Math.max(1, q - 1))}
            disabled={qty <= 1 || soldOut}
            aria-label="Decrease quantity"
          >
            <Minus className="size-3.5" />
          </button>
          <span className="w-8 text-center text-sm tabular">{qty}</span>
          <button
            type="button"
            className="grid size-11 place-items-center rounded-r-full text-muted transition hover:text-ink disabled:opacity-40"
            onClick={() => setQty((q) => Math.min(maxQty, q + 1))}
            disabled={qty >= maxQty || soldOut}
            aria-label="Increase quantity"
          >
            <Plus className="size-3.5" />
          </button>
        </div>
        <button type="submit" className="btn btn-dark flex-1 min-w-[180px]" disabled={soldOut}>
          {soldOut ? "Sold out" : `Add to bag — ${money(unitPrice * qty)}`}
        </button>
      </div>

      <div className="grid gap-3 text-[13px] text-muted sm:grid-cols-2">
        <p className="flex items-center gap-2">
          <Truck className="size-4 shrink-0 text-moss" />
          Free shipping over $75 · arrives in 3-8 days
        </p>
        <p className="flex items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-moss" />
          30-day returns, no questions
        </p>
      </div>
      {stock > 0 && stock <= 25 ? (
        <p className="text-[13px] font-medium text-ember">Only {stock} left — ships from the closest warehouse.</p>
      ) : null}
    </form>
  );
}
