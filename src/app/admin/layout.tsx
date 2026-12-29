import { requireUser } from "@/lib/auth";
import { AdminNav } from "@/components/admin-nav";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <div className="admin-shell min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="hidden bg-admin lg:sticky lg:top-0 lg:block lg:h-screen">
        <AdminNav user={user} />
      </aside>
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-4 border-b border-[#e6e4dd] bg-admin px-5 py-3 lg:hidden">
          <span className="display text-lg text-white">Elberto<span className="text-ember">.</span></span>
          <nav className="flex gap-1 overflow-x-auto text-[12px] text-white/70">
            <a href="/admin" className="rounded-full px-3 py-1.5 hover:bg-white/10">Overview</a>
            <a href="/admin/orders" className="rounded-full px-3 py-1.5 hover:bg-white/10">Orders</a>
            <a href="/admin/products" className="rounded-full px-3 py-1.5 hover:bg-white/10">Products</a>
            <a href="/admin/stores" className="rounded-full px-3 py-1.5 hover:bg-white/10">Stores</a>
            <a href="/admin/suppliers" className="rounded-full px-3 py-1.5 hover:bg-white/10">Suppliers</a>
            <a href="/admin/integrations" className="rounded-full px-3 py-1.5 hover:bg-white/10">Integrations</a>
            <a href="/admin/setup" className="rounded-full px-3 py-1.5 hover:bg-white/10">Setup</a>
            <a href="/admin/guide" className="rounded-full px-3 py-1.5 hover:bg-white/10">Tutorial</a>
            <a href="/admin/database" className="rounded-full px-3 py-1.5 hover:bg-white/10">Database</a>
            <a href="/admin/settings" className="rounded-full px-3 py-1.5 hover:bg-white/10">Settings</a>
          </nav>
        </div>
        {children}
      </div>
    </div>
  );
}
