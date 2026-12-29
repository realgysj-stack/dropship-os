"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Save } from "lucide-react";
import { saveSettingsAction, type FormState } from "@/app/actions/admin";
import type { StoreSettings } from "@/lib/queries";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-dark" disabled={pending}>
      <Save className="size-4" /> {pending ? "Saving…" : "Save settings"}
    </button>
  );
}

export function SettingsForm({ settings }: { settings: StoreSettings }) {
  const [state, formAction] = useActionState<FormState, FormData>(saveSettingsAction, {});
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-3">
      <div className="admin-card p-5">
        <p className="text-[13px] font-medium">Store identity</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="storeName" className="label">Store name</label>
            <input id="storeName" name="storeName" defaultValue={settings.storeName} className={`field ${errors.storeName ? "border-ember" : ""}`} />
            {errors.storeName ? <p className="mt-1 text-[11.5px] text-ember">{errors.storeName}</p> : null}
          </div>
          <div>
            <label htmlFor="supportEmail" className="label">Support email</label>
            <input id="supportEmail" name="supportEmail" type="email" defaultValue={settings.supportEmail} className={`field ${errors.supportEmail ? "border-ember" : ""}`} />
            {errors.supportEmail ? <p className="mt-1 text-[11.5px] text-ember">{errors.supportEmail}</p> : null}
          </div>
        </div>
      </div>

      <div className="admin-card p-5">
        <p className="text-[13px] font-medium">Pricing & fulfilment rules</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="defaultMarkup" className="label">Default supplier markup (x)</label>
            <input id="defaultMarkup" name="defaultMarkup" type="number" step="0.1" min="1" max="10" defaultValue={settings.defaultMarkup} className={`field ${errors.defaultMarkup ? "border-ember" : ""}`} />
            {errors.defaultMarkup ? <p className="mt-1 text-[11.5px] text-ember">{errors.defaultMarkup}</p> : null}
            <p className="mt-1 text-[11px] text-muted">Applied when importing from a supplier feed.</p>
          </div>
          <div>
            <label htmlFor="freeShippingThreshold" className="label">Free shipping over (USD)</label>
            <input id="freeShippingThreshold" name="freeShippingThreshold" type="number" step="1" min="0" defaultValue={(settings.freeShippingThreshold / 100).toFixed(0)} className={`field ${errors.freeShippingThreshold ? "border-ember" : ""}`} aria-invalid={errors.freeShippingThreshold ? true : undefined} />
            {errors.freeShippingThreshold ? <p className="mt-1 text-[11.5px] text-ember">{errors.freeShippingThreshold}</p> : null}
          </div>
          <div>
            <label htmlFor="lowStockThreshold" className="label">Low stock threshold (units)</label>
            <input id="lowStockThreshold" name="lowStockThreshold" type="number" step="1" min="0" defaultValue={settings.lowStockThreshold} className={`field ${errors.lowStockThreshold ? "border-ember" : ""}`} aria-invalid={errors.lowStockThreshold ? true : undefined} />
            {errors.lowStockThreshold ? <p className="mt-1 text-[11.5px] text-ember">{errors.lowStockThreshold}</p> : null}
          </div>
          <div>
            <label htmlFor="taxRate" className="label">Tax rate (%)</label>
            <input id="taxRate" name="taxRate" type="number" step="0.1" min="0" max="30" defaultValue={settings.taxRate} className={`field ${errors.taxRate ? "border-ember" : ""}`} />
            {errors.taxRate ? <p className="mt-1 text-[11.5px] text-ember">{errors.taxRate}</p> : null}
          </div>
        </div>
      </div>

      <div className="admin-card p-5">
        <p className="text-[13px] font-medium">Automation</p>
        <div className="mt-4 space-y-3">
          <label className="flex items-start gap-3 rounded-lg border border-[#e6e4dd] p-3.5">
            <input type="checkbox" name="autoRouteSuppliers" defaultChecked={settings.autoRouteSuppliers} className="mt-0.5 size-4 accent-[#16150f]" />
            <span>
              <span className="block text-[12.5px] font-medium">Auto-route orders to suppliers</span>
              <span className="block text-[11.5px] text-muted">Splits line items by supplier and creates a purchase order on payment.</span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-lg border border-[#e6e4dd] p-3.5">
            <input type="checkbox" name="autoFulfill" defaultChecked={settings.autoFulfill} className="mt-0.5 size-4 accent-[#16150f]" />
            <span>
              <span className="block text-[12.5px] font-medium">Auto-fulfil when supplier confirms</span>
              <span className="block text-[11.5px] text-muted">Marks items shipped as soon as the supplier returns tracking.</span>
            </span>
          </label>
        </div>
      </div>

      {state.error ? <p className="rounded-lg bg-[#f7e4e1] px-4 py-3 text-[12.5px] text-[#a33a26]">{state.error}</p> : null}
      {state.success ? <p className="rounded-lg bg-moss-soft px-4 py-3 text-[12.5px] text-moss">{state.success}</p> : null}

      <div className="flex items-center gap-3">
        <Submit />
        <p className="text-[11px] text-muted">Changes apply to new orders immediately.</p>
      </div>
    </form>
  );
}
