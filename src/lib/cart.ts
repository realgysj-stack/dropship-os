import { cookies } from "next/headers";
import { db } from "./db";
import { randomToken } from "./crypto";

export const CART_COOKIE = "dos_cart";
export const DISCOUNT_COOKIE = "dos_discount";

/** Resolve the current cart id without creating one (safe for read-only pages). */
export async function readCartId(): Promise<number | null> {
  const jar = await cookies();
  const token = jar.get(CART_COOKIE)?.value;
  if (!token) return null;
  const row = db().prepare("SELECT id FROM carts WHERE token = ?").get(token) as { id: number } | undefined;
  return row?.id ?? null;
}

/** Resolve the cart id, creating a cart + cookie when the visitor has none. */
export async function ensureCartId(): Promise<number> {
  const jar = await cookies();
  const token = jar.get(CART_COOKIE)?.value;
  if (token) {
    const row = db().prepare("SELECT id FROM carts WHERE token = ?").get(token) as { id: number } | undefined;
    if (row) return row.id;
  }
  const fresh = token ?? randomToken(18);
  const info = db().prepare("INSERT INTO carts (token) VALUES (?)").run(fresh);
  jar.set(CART_COOKIE, fresh, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return Number(info.lastInsertRowid);
}
