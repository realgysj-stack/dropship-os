import { beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Keep the hashing cost out of the loop so a 5000-key flood runs in milliseconds; the throttle
// bookkeeping under test is untouched.
vi.mock("@/lib/crypto", () => ({
  hashPassword: (value: string) => `hashed:${value}`,
  verifyPassword: (value: string, hash: string) => hash === `hashed:${value}`,
  randomToken: () => "test-token",
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, delete: () => {} }) }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("redirect");
  },
}));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-throttle-test-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const { login } = await import("@/lib/auth");
const { db } = await import("@/lib/db");

const EMAIL = "owner@example.com";
const PASSWORD = "correct horse battery staple";

describe("staff login throttle", () => {
  beforeAll(() => {
    db()
      .prepare("INSERT INTO users (email, name, role, password_hash) VALUES (?, ?, ?, ?)")
      .run(EMAIL, "Owner", "owner", `hashed:${PASSWORD}`);
  });

  it("locks the account after repeated failures", async () => {
    for (let i = 0; i < 8; i += 1) {
      expect((await login(EMAIL, "wrong")).ok).toBe(false);
    }
    const result = await login(EMAIL, PASSWORD);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/too many attempts/i);
  });

  it("throttles one caller across many accounts before hashing", async () => {
    const caller = "203.0.113.9";
    for (let i = 0; i < 45; i += 1) {
      await login(`spray-${i}@example.com`, "wrong", caller);
    }
    const result = await login(EMAIL, PASSWORD, caller);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/too many attempts/i);
  });

  it("does not clear the lockout when junk emails flood the throttle", async () => {
    const junk = 5200;
    for (let i = 0; i < junk; i += 1) {
      await login(`junk-${i}@example.com`, "wrong");
    }
    const result = await login(EMAIL, PASSWORD);
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/too many attempts/i);
  });
});
