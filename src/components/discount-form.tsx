"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Plus } from "lucide-react";
import { createDiscountAction, type FormState } from "@/app/actions/admin";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-dark btn-sm" disabled={pending}>
      <Plus className="size-3.5" /> {pending ? "Creating…" : "Create code"}
    </button>
  );
}

export function DiscountForm() {
  const [state, formAction] = useActionState<FormState, FormData>(createDiscountAction, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="admin-card p-5">
      <p className="text-[13px] font-medium">New discount</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="code" className="label">Code</label>
          <input id="code" name="code" placeholder="SUMMER15" required className={`field h-10 text-[13px] uppercase ${errors.code ? "border-ember" : ""}`} />
          {errors.code ? <p className="mt-1 text-[11px] text-ember">{errors.code}</p> : null}
        </div>
        <div>
          <label htmlFor="type" className="label">Type</label>
          <select id="type" name="type" defaultValue="percent" className={`field h-10 text-[13px] ${errors.type ? "border-ember" : ""}`} aria-invalid={errors.type ? true : undefined}>
            <option value="percent">Percent off</option>
            <option value="fixed">Fixed amount off</option>
            <option value="shipping">Free shipping</option>
          </select>
          {errors.type ? <p className="mt-1 text-[11px] text-ember">{errors.type}</p> : null}
        </div>
        <div>
          <label htmlFor="value" className="label">Value</label>
          <input id="value" name="value" type="number" step="0.01" placeholder="15" required className={`field h-10 text-[13px] ${errors.value ? "border-ember" : ""}`} />
          {errors.value ? <p className="mt-1 text-[11px] text-ember">{errors.value}</p> : null}
        </div>
        <div>
          <label htmlFor="minSubtotal" className="label">Min spend (USD)</label>
          <input id="minSubtotal" name="minSubtotal" type="number" step="1" placeholder="0" className={`field h-10 text-[13px] ${errors.minSubtotal ? "border-ember" : ""}`} aria-invalid={errors.minSubtotal ? true : undefined} />
          {errors.minSubtotal ? <p className="mt-1 text-[11px] text-ember">{errors.minSubtotal}</p> : null}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <p className="text-[11px] text-muted">Percent codes accept 1-90. Percent of subtotal, applied before tax.</p>
        <Submit />
      </div>
      {state.success ? <p className="mt-3 rounded-lg bg-moss-soft px-3 py-2 text-[12px] text-moss">{state.success}</p> : null}
    </form>
  );
}
