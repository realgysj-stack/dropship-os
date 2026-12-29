import { getOrderByNumber } from "@/lib/queries";
import { apiError, json, preflightResponse } from "@/lib/api";
import type { OrderStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

const NOT_FOUND = "We couldn't find that order.";

const STEPS = ["Confirmed", "Shipped", "Delivered"] as const;
const RANK: Record<OrderStatus, number> = { pending: 0, processing: 1, shipped: 2, delivered: 3, cancelled: -1 };

type TimelineEntry = { label: string; at: string | null; done: boolean };

function timelineFor(status: OrderStatus, createdAt: string): TimelineEntry[] {
  const rank = RANK[status] ?? 1;
  if (rank < 0) return [{ label: "Cancelled", at: createdAt, done: true }];
  // Only the placement time is stored, so later milestones carry no timestamp of their own.
  return STEPS.map((label, index) => ({
    label,
    at: index === 0 ? createdAt : null,
    done: rank >= index + 1,
  }));
}

export async function GET(request: Request, context: { params: Promise<{ number: string }> }) {
  const { number } = await context.params;
  const email = (new URL(request.url).searchParams.get("email") ?? "").trim();

  try {
    // A missing email is treated exactly like a wrong one: same message, no order enumeration.
    if (!email) return apiError(NOT_FOUND, 404);
    const order = getOrderByNumber(number, email);
    if (!order) return apiError(NOT_FOUND, 404);

    return json({
      order: {
        number: order.number,
        status: order.status,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
        totalCents: order.total,
        subtotalCents: order.subtotal,
        shippingCents: order.shipping,
        taxCents: order.tax,
        discountCents: order.discount,
        items: order.items.map((item) => ({
          title: item.title,
          variantName: item.variant,
          qty: item.qty,
          unitPriceCents: item.unitPrice,
          image: item.image,
        })),
        timeline: timelineFor(order.status, order.createdAt),
      },
    });
  } catch (error) {
    console.error("GET /api/orders/[number] failed", { number, error });
    return apiError("We couldn't load that order. Please try again.", 500);
  }
}
