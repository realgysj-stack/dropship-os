import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { listSuppliers } from "@/lib/queries";
import { ProductForm } from "@/components/product-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "New product" };

export default function NewProductPage() {
  const suppliers = listSuppliers().map((s) => ({ id: s.id, name: s.name }));

  return (
    <div className="px-5 py-7 sm:px-8">
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Catalogue
      </Link>
      <h1 className="mt-3 text-2xl font-medium tracking-tight">New product</h1>
      <p className="mt-1 text-[13px] text-muted">Add something to the catalogue. It goes live as soon as status is active.</p>
      <div className="mt-5">
        <ProductForm suppliers={suppliers} />
      </div>
    </div>
  );
}
