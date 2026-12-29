import Link from "next/link";
import { ArrowRight, Minus, Plus, ShoppingBag, Tag, Trash2, Truck } from "lucide-react";
import { applyDiscountAction, cartTotals, removeCartItemAction, updateCartQtyAction } from "@/app/actions/shop";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your bag" };

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<{ discount_error?: string; discount_applied?: string; error?: string }>;
}) {
  const params = await searchParams;
  const cart = await cartTotals();
  const freeShippingGap = Math.max(0, cart.freeShippingThreshold - cart.subtotal);

  if (cart.lines.length === 0) {
    return (
      <div className="shell flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
        <span className="grid size-16 place-items-center rounded-full bg-paper-2">
          <ShoppingBag className="size-6 text-muted" />
        </span>
        <h1 className="mt-6 text-3xl">Your bag is empty</h1>
        <p className="mt-2 max-w-sm text-sm text-muted">
          Nothing in here yet. The best sellers are a good place to start.
        </p>
        <Link href="/products" className="btn btn-dark mt-7">
          Browse products <ArrowRight className="size-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="shell py-12">
      <div className="flex items-baseline justify-between">
        <h1 className="text-[clamp(2rem,4vw,2.8rem)]">Your bag</h1>
        <p className="text-sm text-muted tabular">{cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}</p>
      </div>

      {params.error === "out-of-stock" ? (
        <p className="mt-5 rounded-xl bg-[#f7e4e1] px-4 py-3 text-sm text-[#a33a26]">
          That item just sold out. Try a smaller quantity or a different colour.
        </p>
      ) : null}

      <div className="mt-8 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <div className="rounded-2xl border border-line bg-white">
            {cart.lines.map((line, i) => (
              <div
                key={line.id}
                className={`flex gap-4 p-4 sm:p-5 ${i > 0 ? "border-t border-line" : ""}`}
              >
                <Link href={`/products/${line.slug}`} className="shrink-0 self-start overflow-hidden rounded-xl border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={line.image} alt={line.title} className="size-24 object-cover sm:size-28" />
                </Link>
                <div className="flex flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link href={`/products/${line.slug}`} className="text-[15px] font-medium leading-snug hover:text-ember">
                        {line.title}
                      </Link>
                      {line.variantName ? <p className="mt-0.5 text-[13px] text-muted">{line.variantName}</p> : null}
                      <p className="mt-1 text-[12px] text-muted">
                        {line.inventory > 0 ? "In stock" : "Out of stock"} · ships in 24h
                      </p>
                    </div>
                    <p className="text-[15px] font-medium tabular">{money(line.unitPrice * line.qty)}</p>
                  </div>

                  <div className="mt-auto flex items-center justify-between pt-3">
                    <div className="flex items-center rounded-full border border-line-strong">
                      <form action={updateCartQtyAction}>
                        <input type="hidden" name="itemId" value={line.id} />
                        <input type="hidden" name="qty" value={line.qty - 1} />
                        <button
                          type="submit"
                          className="grid size-11 place-items-center rounded-l-full text-muted hover:text-ink"
                          aria-label={`Decrease quantity of ${line.title}`}
                        >
                          <Minus className="size-3.5" />
                        </button>
                      </form>
                      <span className="w-7 text-center text-[13px] tabular">{line.qty}</span>
                      <form action={updateCartQtyAction}>
                        <input type="hidden" name="itemId" value={line.id} />
                        <input type="hidden" name="qty" value={line.qty + 1} />
                        <button
                          type="submit"
                          className="grid size-11 place-items-center rounded-r-full text-muted hover:text-ink disabled:opacity-40"
                          aria-label={`Increase quantity of ${line.title}`}
                          disabled={line.qty >= line.inventory}
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </form>
                    </div>
                    <form action={removeCartItemAction}>
                      <input type="hidden" name="itemId" value={line.id} />
                      <button type="submit" className="flex min-h-11 items-center gap-1.5 px-1 text-[12px] text-muted transition hover:text-ember">
                        <Trash2 className="size-3.5" /> Remove
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted">
            <Link href="/products" className="link-underline font-medium text-ink">
              Continue shopping
            </Link>
            <span className="flex items-center gap-1.5">
              <Truck className="size-4" />
              {freeShippingGap > 0 ? `${money(freeShippingGap)} away from free shipping` : "Free shipping unlocked"}
            </span>
          </div>
        </div>

        <aside className="lg:sticky lg:top-32 lg:self-start">
          <div className="rounded-2xl border border-line bg-white p-6">
            <h2 className="text-lg">Order summary</h2>

            <form action={applyDiscountAction} className="mt-5">
              <label htmlFor="discount" className="label">Discount code</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
                  <input
                    id="discount"
                    name="code"
                    defaultValue={cart.code ?? ""}
                    placeholder="WELCOME10"
                    className="field pl-9 uppercase"
                  />
                </div>
                <button type="submit" className="btn btn-outline btn-sm">Apply</button>
              </div>
              {params.discount_error ? (
                <p className="mt-2 text-[12px] text-ember">{params.discount_error}</p>
              ) : null}
              {cart.code ? (
                <p className="mt-2 flex items-center justify-between text-[12px] text-moss">
                  <span>{cart.code} applied</span>
                </p>
              ) : null}
              {!cart.code && cart.message ? (
                <p role="status" className="mt-2 text-[12px] text-ember">
                  {cart.message}
                </p>
              ) : null}
              {params.discount_applied ? <p className="mt-2 text-[12px] text-moss">Code applied.</p> : null}
            </form>

            <dl className="mt-5 space-y-2.5 border-t border-line pt-5 text-[14px]">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular">{money(cart.subtotal)}</dd>
              </div>
              {cart.discount > 0 ? (
                <div className="flex justify-between text-moss">
                  <dt>Discount</dt>
                  <dd className="tabular">−{money(cart.discount)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-muted">Shipping</dt>
                <dd className="tabular">{cart.shipping === 0 ? "Free" : money(cart.shipping)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Tax</dt>
                <dd className="tabular">{money(cart.tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-3 text-base font-medium">
                <dt>Total</dt>
                <dd className="tabular">{money(cart.total)}</dd>
              </div>
            </dl>

            <Link href="/checkout" className="btn btn-dark btn-block mt-5">
              Checkout <ArrowRight className="size-4" />
            </Link>
            <p className="mt-3 text-center text-[11px] text-muted">Secure checkout · 30-day returns</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
