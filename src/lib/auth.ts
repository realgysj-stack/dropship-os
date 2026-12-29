import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { hashPassword, randomToken, verifyPassword } from "./crypto";

export const SESSION_COOKIE = "dos_session";
const SESSION_DAYS = 7;

export type SessionUser = { id: number; email: string; name: string; role: string };

type Attempt = { count: number; first: number };
const attempts = new Map<string, Attempt>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const MAX_KEYS = 5000;

// Verified against a throwaway hash when the account does not exist, so login timing
// cannot be used to discover which emails have accounts.
const DUMMY_HASH = hashPassword("timing-equaliser-not-a-real-password");

function throttled(key: string): boolean {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_ATTEMPTS;
}

function recordFailure(key: string) {
  if (attempts.size > MAX_KEYS) attempts.clear();
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) {
    attempts.set(key, { count: 1, first: Date.now() });
  } else {
    entry.count += 1;
  }
}

export async function login(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const key = email.trim().toLowerCase();
  if (!key || !password) return { ok: false, error: "Email and password are required." };
  if (throttled(key)) return { ok: false, error: "Too many attempts. Try again in a few minutes." };

  const row = db().prepare("SELECT id, email, name, role, password_hash FROM users WHERE LOWER(email) = ?").get(key) as
    | { id: number; email: string; name: string; role: string; password_hash: string }
    | undefined;

  // Always do the hashing work, and always let a correct password through: a third party
  // hammering wrong passwords must never be able to lock the real owner out.
  let passwordOk = false;
  if (row) {
    passwordOk = verifyPassword(password, row.password_hash);
  } else {
    verifyPassword(password, DUMMY_HASH);
  }

  if (!passwordOk) {
    recordFailure(key);
    return { ok: false, error: "Those credentials don't match an account." };
  }

  if (!row) return { ok: false, error: "Those credentials don't match an account." };

  attempts.delete(key);
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  db().prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(
    token,
    row.id,
    expires.toISOString().replace("T", " ").slice(0, 19),
  );
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
  return { ok: true };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = db()
    .prepare(
      `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > datetime('now')`,
    )
    .get(token) as SessionUser | undefined;
  return row ?? null;
}

const STAFF_ROLES = new Set(["owner", "admin"]);

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Authentication alone is not authorisation: only staff roles reach the console.
  if (!STAFF_ROLES.has(user.role)) redirect("/");
  return user;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) db().prepare("DELETE FROM sessions WHERE id = ?").run(token);
  jar.delete(SESSION_COOKIE);
}
