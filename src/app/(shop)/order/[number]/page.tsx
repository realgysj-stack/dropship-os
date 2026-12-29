import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, CheckCircle2, MapPin, Package, Truck } from "lucide-react";
import { getOrderByNumber, firstParam } from "@/lib/queries";
import { money } from "@/lib/format";
import { StatusPill } from "@/components/status-pill";
import { OrderTimeline } from "@/components/order-timeline";

export const dynamic = "force-dynamic";
export const metadata = { title: "Order confirmation" };

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ number: string }>;
  searchParams: Promise<{ email?: string }>;
}) {
  const { number } = await params;
  const email = firstParam((await searchParams).email);
  if (!email) {
    return (
      <div className="shell max-w-md py-24 text-center">
        <h1 className="text-3xl">Confirm your email</h1>
        <p className="mt-2 text-sm text-muted">Enter the email used on the order to view it.</p>
        <form action={`/order/${number}`} className="mt-6 flex gap-2">
          <input name="email" type="email" required placeholder="you@example.com" className="field" aria-label="Email" />
          <button type="submit" className="btn btn-dark">View</button>
        </form>
      </div>
    );
  }

  const order = getOrderByNumber(number, email);
  if (!order) notFound();

  const placed = new Date(order.createdAt.replace(" ", "T") + "Z").toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="shell py-12">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="size-8 text-moss" />
          <div>
            <h1 className="text-[clamp(1.8rem,3.4vw,2.5rem)] leading-tight">Thanks, {order.customerName.split(" ")[0]}.</h1>
            <p className="text-sm text-muted">Your order is confirmed and already being routed.</p>
          </div>
        </div>

        <div className="mt-8 rounded-2xl border border-line bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Order</p>
              <p className="mt-1 text-lg font-medium tabular">{order.number}</p>
              <p className="text-[13px] text-muted">Placed {placed}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusPill status={order.status} />
              <StatusPill status={order.paymentStatus} label={order.paymentStatus === "paid" ? "Paid" : order.paymentStatus} />
            </div>
          </div>

          <div className="mt-7 border-t border-line pt-6">
            <OrderTimeline status={order.status} />
          </div>

          {order.trackingNumber ? (
            <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl bg-paper-2 px-4 py-3 text-[13px]">
              <Truck className="size-4 text-moss" />
              <span className="font-medium">{order.carrier ?? "Carrier"}</span>
              <span className="text-muted tabular">{order.trackingNumber}</span>
            </div>
          ) : (
            <p className="mt-6 flex items-center gap-2 text-[13px] text-muted">
              <Package className="size-4" /> Tracking appears here as soon as the supplier dispatches.
            </p>
          )}
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-[1.4fr_1fr]">
          <div className="rounded-2xl border border-line bg-white p-6">
            <h2 className="text-base font-medium">Items</h2>
            <ul className="mt-4 space-y-4">
              {order.items.map((item) => (
                <li key={item.id} className="flex gap-3">
                  {item.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.image} alt="" className="size-14 rounded-lg border border-line object-cover" />
                  ) : null}
                  <div className="flex flex-1 justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-medium leading-snug">{item.title}</p>
                      <p className="text-[12px] text-muted">
                        Qty {item.qty}
                        {item.variant ? ` · ${item.variant}` : ""}
                      </p>
                    </div>
                    <p className="text-[13px] tabular">{money(item.unitPrice * item.qty)}</p>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular">{money(order.subtotal)}</dd>
              </div>
              {order.discount > 0 ? (
                <div className="flex justify-between text-moss">
                  <dt>Discount {order.discountCode ? `(${order.discountCode})` : ""}</dt>
                  <dd className="tabular">−{money(order.discount)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-muted">Shipping</dt>
                <dd className="tabular">{order.shipping === 0 ? "Free" : money(order.shipping)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Tax</dt>
                <dd className="tabular">{money(order.tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-[14px] font-medium">
                <dt>Total</dt>
                <dd className="tabular">{money(order.total)}</dd>
              </div>
            </dl>
          </div>

          <div className="space-y-6">
            <div className="rounded-2xl border border-line bg-white p-6">
              <h2 className="flex items-center gap-2 text-base font-medium">
                <MapPin className="size-4 text-muted" /> Shipping to
              </h2>
              <address className="mt-3 text-[13px] not-italic leading-relaxed text-ink-soft">
                {order.customerName}
                <br />
                {order.address.line1}
                <br />
                {[order.address.city, order.address.region, order.address.postal].filter(Boolean).join(", ")}
                <br />
                {order.address.country}
              </address>
              <p className="mt-3 text-[12px] text-muted">{order.email}</p>
            </div>
            <Link href="/products" className="btn btn-outline btn-block">
              Continue shopping <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>

        <p className="mt-8 text-center text-[12px] text-muted">
          Need help? Reply to your confirmation email or{" "}
          <Link href="/policies/contact" className="underline underline-offset-4">contact support</Link>. Keep your order
          number handy — you can track it any time.
        </p>
      </div>
    </div>
  );
}
