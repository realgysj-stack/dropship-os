"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Boxes,
  BrainCircuit,
  Compass,
  Database,
  LayoutDashboard,
  LogOut,
  Package,
  Percent,
  Plug,
  Settings,
  ShoppingCart,
  Store,
  Truck,
  Users,
} from "lucide-react";
import { logoutAction } from "@/app/actions/admin";

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/orders", label: "Orders", icon: ShoppingCart },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/stores", label: "Stores", icon: Store },
  { href: "/admin/suppliers", label: "Suppliers", icon: Truck },
  { href: "/admin/customers", label: "Customers", icon: Users },
  { href: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/admin/discounts", label: "Discounts", icon: Percent },
  { href: "/admin/ai", label: "Assistant models", icon: BrainCircuit },
  { href: "/admin/integrations", label: "Integrations", icon: Plug },
  { href: "/admin/setup", label: "Setup", icon: Compass },
  { href: "/admin/database", label: "Database", icon: Database },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

export function AdminNav({ user }: { user: { name: string; email: string } }) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-2 pt-6">
        <Link href="/" className="display text-xl text-white">
          Elberto<span className="text-ember">.</span>
        </Link>
        <p className="mt-1 text-[10px] uppercase tracking-[0.2em] text-white/70">Shops</p>
      </div>

      <nav className="mt-5 flex-1 space-y-0.5 px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
          return (
            <Link key={href} href={href} className="admin-nav-link" data-active={active}>
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <Link href="/products" className="admin-nav-link">
          <Boxes className="size-4" />
          View storefront
        </Link>
        <div className="mt-2 flex items-center gap-2.5 rounded-lg px-2 py-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ember text-[11px] font-semibold text-white">
            {user.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-white">{user.name}</p>
            <p className="truncate text-[10px] text-white/40">{user.email}</p>
          </div>
          <form action={logoutAction}>
            <button type="submit" className="text-white/40 transition hover:text-white" aria-label="Sign out">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
