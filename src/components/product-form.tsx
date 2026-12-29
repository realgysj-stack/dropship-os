"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Save } from "lucide-react";
import { saveProductAction, type FormState } from "@/app/actions/admin";
import type { Product } from "@/lib/types";
import { marginPercent } from "@/lib/format";

const CATEGORIES = ["Audio", "Wearables", "Home", "Travel", "Fitness", "Beauty"];

function Submit({ isNew }: { isNew: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-dark" disabled={pending}>
      <Save className="size-4" /> {pending ? "Saving…" : isNew ? "Create product" : "Save changes"}
    </button>
  );
}

export function ProductForm({
  product,
  suppliers,
}: {
  product?: Product;
  suppliers: { id: number; name: string }[];
}) {
  const [state, formAction] = useActionState<FormState, FormData>(saveProductAction, {});
  const [price, setPrice] = useState(product ? (product.price / 100).toFixed(2) : "");
  const [cost, setCost] = useState(product ? (product.cost / 100).toFixed(2) : "");
  const errors = state.fieldErrors ?? {};

  const priceNum = Number(price) * 100;
  const costNum = Number(cost) * 100;
  const margin = Number.isFinite(priceNum) && Number.isFinite(costNum) && priceNum > 0 ? marginPercent(priceNum, costNum) : null;
  const profit = Number.isFinite(priceNum) && Number.isFinite(costNum) ? priceNum - costNum : null;

  const input = (name: string, label: string, opts: { type?: string; placeholder?: string; required?: boolean; step?: string; className?: string; defaultValue?: string; textarea?: boolean } = {}) => (
    <div className={opts.className}>
      <label htmlFor={name} className="label">{label}</label>
      {opts.textarea ? (
        <textarea
          id={name}
          name={name}
          rows={5}
          defaultValue={opts.defaultValue}
          placeholder={opts.placeholder}
          className={`field ${errors[name] ? "border-ember" : ""}`}
        />
      ) : (
        <input
          id={name}
          name={name}
          type={opts.type ?? "text"}
          step={opts.step}
          defaultValue={opts.defaultValue}
          placeholder={opts.placeholder}
          required={opts.required}
          className={`field ${errors[name] ? "border-ember" : ""}`}
          onChange={name === "price" ? (e) => setPrice(e.target.value) : name === "cost" ? (e) => setCost(e.target.value) : undefined}
        />
      )}
      {errors[name] ? <p className="mt-1 text-[11.5px] text-ember">{errors[name]}</p> : null}
    </div>
  );

  return (
    <form action={formAction} className="grid gap-3 lg:grid-cols-[1.6fr_1fr]">
      {product ? <input type="hidden" name="id" value={product.id} /> : null}

      <div className="space-y-3">
        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Basics</p>
          <div className="mt-4 grid gap-4">
            {input("title", "Title", { defaultValue: product?.title, placeholder: "Aurora ANC Headphones", required: true })}
            {input("subtitle", "Tagline", { defaultValue: product?.subtitle, placeholder: "One line that sells it" })}
            {input("description", "Description", { defaultValue: product?.description, textarea: true, placeholder: "What makes it worth buying…" })}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="category" className="label">Category</label>
                <select id="category" name="category" defaultValue={product?.category ?? "Home"} className="field">
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                {errors.category ? <p className="mt-1 text-[11.5px] text-ember">{errors.category}</p> : null}
              </div>
              {input("tags", "Tags", { defaultValue: product?.tags.join(", "), placeholder: "bestseller, wireless" })}
            </div>
          </div>
        </div>

        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Pricing & margin</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {input("price", "Sell price (USD)", { type: "number", step: "0.01", defaultValue: product ? (product.price / 100).toFixed(2) : "", placeholder: "129.00", required: true })}
            {input("compareAt", "Compare-at", { type: "number", step: "0.01", defaultValue: product?.compareAt ? (product.compareAt / 100).toFixed(2) : "", placeholder: "179.00" })}
            {input("cost", "Supplier cost", { type: "number", step: "0.01", defaultValue: product ? (product.cost / 100).toFixed(2) : "", placeholder: "41.20", required: true })}
          </div>
          <div className="mt-4 flex flex-wrap gap-6 rounded-lg bg-paper-2 px-4 py-3 text-[12.5px]">
            <span>
              <span className="text-muted">Margin </span>
              <span className="font-medium tabular">{margin != null ? `${margin.toFixed(1)}%` : "—"}</span>
            </span>
            <span>
              <span className="text-muted">Profit / unit </span>
              <span className="font-medium tabular">{profit != null && Number.isFinite(profit) ? `$${(profit / 100).toFixed(2)}` : "—"}</span>
            </span>
            <span className="text-muted">Updates live as you type</span>
          </div>
        </div>

        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Media</p>
          <div className="mt-4">
            {input("hero", "Hero image URL", { defaultValue: product?.hero, placeholder: "https://images.unsplash.com/…" })}
            <p className="mt-2 text-[11px] text-muted">Paste any public image URL. Uploads can be wired to S3 or Cloudinary later.</p>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="admin-card p-5">
          <p className="text-[13px] font-medium">Operations</p>
          <div className="mt-4 grid gap-4">
            <div>
              <label htmlFor="supplierId" className="label">Supplier</label>
              <select id="supplierId" name="supplierId" defaultValue={product?.supplierId ?? ""} className="field">
                <option value="">Unassigned</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            {input("inventory", "Inventory", { type: "number", defaultValue: product ? String(product.inventory) : "0", required: true })}
            <div>
              <label htmlFor="status" className="label">Status</label>
              <select id="status" name="status" defaultValue={product?.status ?? "active"} className="field">
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
        </div>

        {state.error ? <p className="rounded-lg bg-[#f7e4e1] px-4 py-3 text-[12.5px] text-[#a33a26]">{state.error}</p> : null}

        <div className="admin-card p-5">
          <Submit isNew={!product} />
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Publishing makes the product visible on the storefront immediately. Drafts stay hidden.
          </p>
        </div>
      </div>
    </form>
  );
}
