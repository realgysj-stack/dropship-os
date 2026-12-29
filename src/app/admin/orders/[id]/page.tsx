import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, Truck } from "lucide-react";
import { getOrderById } from "@/lib/queries";
import { money, dateTime, marginPercent } from "@/lib/format";
import { StatusPill } from "@/components/status-pill";
import { addTrackingAction, updateOrderStatusAction } from "@/app/actions/admin";
import { DEMO_BADGE_CLASS, DEMO_BADGE_TITLE, isDemoEmail } from "@/lib/demo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Order detail" };

const STATUSES = ["pending", "processing", "shipped", "delivered", "cancelled"];

const ORDER_ERRORS: Record<string, string> = {
  "invalid-transition": "That status change isn't allowed from the order's current state.",
  "tracking-required": "Enter a tracking number.",
  "tracking-invalid": "Tracking numbers are 6-40 letters, digits or dashes.",
};

export default async function AdminOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const errorCode = Array.isArray((await searchParams).error) ? undefined : (await searchParams).error;
  const errorMessage = errorCode ? ORDER_ERRORS[errorCode] : undefined;
  const orderId = Number(id);
  if (!Number.isInteger(orderId)) notFound();
  const order = getOrderById(orderId);
  if (!order) notFound();

  const netRevenue = order.subtotal - order.discount;
  const profit = netRevenue - order.cost;

  return (
    <div className="px-5 py-7 sm:px-8">
      <Link href="/admin/orders" className="inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> All orders
      </Link>

      {errorMessage ? (
        <p role="alert" className="mt-4 rounded-xl bg-[#f7e4e1] px-4 py-3 text-[13px] text-[#a33a26]">
          {errorMessage}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-medium tracking-tight tabular">{order.number}</h1>
            {isDemoEmail(order.email) ? (
              <span className={DEMO_BADGE_CLASS} title={DEMO_BADGE_TITLE}>Demo</span>
            ) : null}
            <StatusPill status={order.status} />
            <StatusPill status={order.paymentStatus} />
          </div>
          <p className="mt-1 text-[13px] text-muted">Placed {dateTime(order.createdAt)} · {order.itemCount} items</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form action={updateOrderStatusAction} className="flex items-center gap-2">
            <input type="hidden" name="orderId" value={order.id} />
            <select name="status" defaultValue={order.status} className="field h-10 w-36 text-[13px]" aria-label="Order status">
              {STATUSES.map((s) => (
                <option key={s} value={s} className="capitalize">{s}</option>
              ))}
            </select>
            <button type="submit" className="btn btn-dark btn-sm h-10">Update</button>
          </form>
        </div>
      </div>

      <div className="mt-5 grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-3">
          <div className="admin-card overflow-hidden">
            <p className="px-5 py-4 text-[13px] font-medium">Line items</p>
            <div className="overflow-x-auto">
              <table className="data">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Supplier</th>
                    <th>Fulfilment</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Unit</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          {item.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.image} alt="" className="size-9 rounded-lg border border-[#e6e4dd] object-cover" />
                          ) : null}
                          <div>
                            <p className="text-[13px] font-medium">{item.title}</p>
                            {item.variant ? <p className="text-[11px] text-muted">{item.variant}</p> : null}
                          </div>
                        </div>
                      </td>
                      <td>
                        <p className="text-[12px]">{item.supplierName ?? "—"}</p>
                        {item.supplierOrderId ? <p className="text-[10.5px] text-muted tabular">{item.supplierOrderId}</p> : null}
                      </td>
                      <td><StatusPill status={item.fulfillmentStatus} /></td>
                      <td className="text-right tabular">{item.qty}</td>
                      <td className="text-right tabular">{money(item.unitPrice)}</td>
                      <td className="text-right tabular">{money(item.unitPrice * item.qty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="grid gap-2 border-t border-[#efede7] px-5 py-4 text-[13px] sm:grid-cols-2">
              <div className="flex justify-between sm:justify-start sm:gap-6">
                <dt className="text-muted">Subtotal</dt>
                <dd className="tabular">{money(order.subtotal)}</dd>
              </div>
              <div className="flex justify-between sm:justify-start sm:gap-6">
                <dt className="text-muted">Shipping</dt>
                <dd className="tabular">{order.shipping === 0 ? "Free" : money(order.shipping)}</dd>
              </div>
              <div className="flex justify-between sm:justify-start sm:gap-6">
                <dt className="text-muted">Discount</dt>
                <dd className="tabular">−{money(order.discount)}</dd>
              </div>
              <div className="flex justify-between sm:justify-start sm:gap-6">
                <dt className="text-muted">Tax</dt>
                <dd className="tabular">{money(order.tax)}</dd>
              </div>
              <div className="flex justify-between text-[14px] font-medium sm:justify-start sm:gap-6">
                <dt>Total</dt>
                <dd className="tabular">{money(order.total)}</dd>
              </div>
              <div className="flex justify-between text-moss sm:justify-start sm:gap-6">
                <dt>Profit</dt>
                <dd className="tabular">{money(profit)} · {marginPercent(netRevenue, order.cost).toFixed(0)}%</dd>
              </div>
            </dl>
          </div>

          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">Tracking</p>
            {order.trackingNumber ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-paper-2 px-3.5 py-2.5 text-[12.5px]">
                <Truck className="size-3.5 text-moss" />
                <span className="font-medium">{order.carrier ?? "Carrier"}</span>
                <span className="tabular text-muted">{order.trackingNumber}</span>
              </div>
            ) : (
              <p className="mt-1 text-[12px] text-muted">No tracking yet. Adding one moves the order to shipped.</p>
            )}
            <form action={addTrackingAction} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="orderId" value={order.id} />
              <input name="tracking" defaultValue={order.trackingNumber ?? ""} placeholder="Tracking number" className="field h-10 flex-1 text-[13px]" required />
              <input name="carrier" defaultValue={order.carrier ?? ""} placeholder="Carrier" className="field h-10 w-36 text-[13px]" />
              <button type="submit" className="btn btn-outline btn-sm h-10 bg-white">Save</button>
            </form>
          </div>

          {order.notes ? (
            <div className="admin-card p-5">
              <p className="text-[13px] font-medium">Customer notes</p>
              <p className="mt-1.5 text-[12.5px] text-ink-soft">{order.notes}</p>
            </div>
          ) : null}
        </div>

        <div className="space-y-3">
          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">Customer</p>
            <p className="mt-2 text-[13px]">{order.customerName}</p>
            <p className="text-[12px] text-muted">{order.email}</p>
            <div className="mt-4 flex items-start gap-2 border-t border-[#efede7] pt-3 text-[12.5px] text-ink-soft">
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted" />
              <address className="not-italic leading-relaxed">
                {order.address.line1}
                <br />
                {[order.address.city, order.address.region, order.address.postal].filter(Boolean).join(", ")}
                <br />
                {order.address.country}
              </address>
            </div>
          </div>

          <div className="admin-card p-5">
            <p className="text-[13px] font-medium">Supplier routing</p>
            <ul className="mt-3 space-y-2.5">
              {Array.from(new Set(order.items.map((i) => i.supplierName ?? "Unassigned"))).map((name) => (
                <li key={name} className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span>{name}</span>
                  <span className="pill bg-moss-soft text-moss">auto-routed</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              Orders split automatically per supplier. Connect a live API key to transmit purchase orders instantly.
            </p>
          </div>

          <div className="admin-card p-5 text-[12.5px]">
            <p className="text-[13px] font-medium">Meta</p>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between gap-2"><dt className="text-muted">Discount code</dt><dd>{order.discountCode ?? "—"}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Currency</dt><dd>USD</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Cost of goods</dt><dd className="tabular">{money(order.cost)}</dd></div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
