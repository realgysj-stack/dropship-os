import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { listSuppliers } from "@/lib/queries";
import { db } from "@/lib/db";
import { ProductForm } from "@/components/product-form";
import { getProductBySlug } from "@/lib/queries";
import { deleteProductAction } from "@/app/actions/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit product" };

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const productId = Number(id);
  if (!Number.isInteger(productId)) notFound();

  const row = db().prepare("SELECT slug FROM products WHERE id = ?").get(productId) as { slug: string } | undefined;
  if (!row) notFound();
  const product = getProductBySlug(row.slug);
  if (!product) notFound();

  const suppliers = listSuppliers().map((s) => ({ id: s.id, name: s.name }));

  return (
    <div className="px-5 py-7 sm:px-8">
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Catalogue
      </Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">{product.title}</h1>
          <p className="mt-1 text-[13px] text-muted">Editing product #{product.id} · {product.category}</p>
        </div>
        <div className="flex gap-2">
          <Link href={`/products/${product.slug}`} className="btn btn-outline btn-sm bg-white">
            <ExternalLink className="size-3.5" /> View on storefront
          </Link>
          <form action={deleteProductAction}>
            <input type="hidden" name="productId" value={product.id} />
            <button type="submit" className="btn btn-outline btn-sm bg-white text-[#a33a26]">
              Archive
            </button>
          </form>
        </div>
      </div>

      {saved ? (
        <p className="mt-4 rounded-lg bg-moss-soft px-4 py-2.5 text-[12.5px] text-moss">Product saved.</p>
      ) : null}

      <div className="mt-5">
        <ProductForm product={product} suppliers={suppliers} />
      </div>
    </div>
  );
}
