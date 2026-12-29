import Link from "next/link";
import { ShoppingBag, Search, Truck } from "lucide-react";
import { cartTotals } from "@/app/actions/shop";
import { getCategories } from "@/lib/queries";

export async function SiteHeader() {
  const [cart, categories] = await Promise.all([cartTotals(), Promise.resolve(getCategories())]);
  const topCategories = categories.slice(0, 3).map((c) => c.name);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur-xl">
      <div className="bg-ink text-paper">
        <div className="shell flex h-9 items-center justify-center gap-2 text-[11px] tracking-[0.16em] uppercase">
          <Truck className="size-3.5" aria-hidden />
          <span>Free shipping over $75</span>
          <span className="hidden text-white/40 sm:inline">/</span>
          <span className="hidden sm:inline">30-day returns</span>
          <span className="hidden text-white/40 sm:inline">/</span>
          <span className="hidden sm:inline">Ships in 24h</span>
        </div>
      </div>
      <div className="shell flex h-[68px] items-center justify-between gap-6">
        <Link href="/" className="display text-[22px] leading-none tracking-tight">
          Northwind<span className="text-ember">.</span>
        </Link>

        <nav className="hidden items-center gap-7 text-[13px] font-medium md:flex">
          <Link href="/products" className="link-underline">
            Shop all
          </Link>
          {topCategories.map((c) => (
            <Link key={c} href={`/products?category=${encodeURIComponent(c)}`} className="link-underline">
              {c}
            </Link>
          ))}
          <Link href="/track" className="link-underline">
            Track order
          </Link>
        </nav>

        <div className="flex items-center gap-1">
          <Link href="/products" aria-label="Search products" className="btn btn-ghost rounded-full p-2.5">
            <Search className="size-[18px]" />
          </Link>
          <Link href="/cart" className="btn btn-ghost rounded-full px-3 py-2.5" aria-label={`Cart, ${cart.itemCount} items`}>
            <ShoppingBag className="size-[18px]" />
            <span className="text-[13px] font-medium tabular">{cart.itemCount > 0 ? cart.itemCount : "Cart"}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
