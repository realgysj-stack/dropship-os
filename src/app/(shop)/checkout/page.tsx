import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { cartTotals } from "@/app/actions/shop";
import { money } from "@/lib/format";
import { CheckoutForm } from "@/components/checkout-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Checkout" };

export default async function CheckoutPage() {
  const cart = await cartTotals();
  if (cart.lines.length === 0) redirect("/cart");

  return (
    <div className="shell py-12">
      <Link href="/cart" className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Back to bag
      </Link>
      <div className="mt-6 grid gap-12 lg:grid-cols-[1.35fr_1fr]">
        <div>
          <h1 className="text-[clamp(2rem,4vw,2.8rem)]">Checkout</h1>
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted">
            <Lock className="size-3.5" /> Encrypted end to end
          </p>
          <div className="mt-8">
            <CheckoutForm total={money(cart.total)} />
          </div>
        </div>

        <aside className="lg:sticky lg:top-32 lg:self-start">
          <div className="rounded-2xl border border-line bg-white p-6">
            <h2 className="text-lg">Your order</h2>
            <ul className="mt-5 space-y-4">
              {cart.lines.map((line) => (
                <li key={line.id} className="flex gap-3">
                  <div className="relative shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={line.image} alt={line.title} className="size-16 rounded-lg border border-line object-cover" />
                    <span className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-ink text-[10px] text-white tabular">
                      {line.qty}
                    </span>
                  </div>
                  <div className="flex flex-1 justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-medium leading-snug">{line.title}</p>
                      {line.variantName ? <p className="text-[12px] text-muted">{line.variantName}</p> : null}
                    </div>
                    <p className="text-[13px] tabular">{money(line.unitPrice * line.qty)}</p>
                  </div>
                </li>
              ))}
            </ul>

            <dl className="mt-5 space-y-2.5 border-t border-line pt-5 text-[14px]">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular">{money(cart.subtotal)}</dd>
              </div>
              {cart.discount > 0 ? (
                <div className="flex justify-between text-moss">
                  <dt>Discount {cart.code ? `(${cart.code})` : ""}</dt>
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
          </div>
        </aside>
      </div>
    </div>
  );
}
