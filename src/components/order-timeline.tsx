import { Check, Circle } from "lucide-react";
import type { OrderStatus } from "@/lib/types";

const STEPS: { key: OrderStatus; label: string; copy: string }[] = [
  { key: "processing", label: "Confirmed", copy: "Payment captured, routing to supplier" },
  { key: "shipped", label: "Shipped", copy: "Handed to the carrier" },
  { key: "delivered", label: "Delivered", copy: "Left with the recipient" },
];

const ORDER: Record<OrderStatus, number> = { pending: 0, processing: 1, shipped: 2, delivered: 3, cancelled: -1 };

export function OrderTimeline({ status }: { status: OrderStatus }) {
  if (status === "cancelled") {
    return (
      <div className="rounded-xl bg-[#f7e4e1] px-4 py-3 text-[13px] text-[#a33a26]">
        This order was cancelled and the payment refunded.
      </div>
    );
  }
  const current = ORDER[status] ?? 1;

  return (
    <ol className="grid gap-4 sm:grid-cols-3">
      {STEPS.map((step, i) => {
        const done = current > i;
        const active = current === i + 1;
        return (
          <li key={step.key} className="relative">
            <div className="flex items-center gap-2">
              <span
                className={`grid size-6 shrink-0 place-items-center rounded-full border ${
                  done || active ? "border-moss bg-moss text-white" : "border-line-strong bg-white text-muted"
                }`}
              >
                {done ? <Check className="size-3.5" /> : <Circle className="size-2 fill-current" />}
              </span>
              <span className={`text-[13px] font-medium ${done || active ? "text-ink" : "text-muted"}`}>{step.label}</span>
            </div>
            <p className="ml-8 mt-1 text-[12px] leading-snug text-muted">{step.copy}</p>
            {i < STEPS.length - 1 ? (
              <span className={`absolute left-[11px] top-7 h-[calc(100%-12px)] w-px sm:hidden ${done ? "bg-moss" : "bg-line"}`} />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
