import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-merchant-security-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

const { loginMerchant, signInWithVerifiedEmail, signupMerchant } = await import("@/lib/merchants");
const { db } = await import("@/lib/db");

const SQUATTED = "owner@corp.example";
const PASSWORD = "attacker-chosen-password";

describe("verified sign-in claims an existing account", () => {
  beforeAll(() => {
    const created = signupMerchant({ storeName: "Squatted Shop", email: SQUATTED, password: PASSWORD });
    expect(created.ok).toBe(true);
    // The squatter is signed in before the real owner proves the address.
    expect(loginMerchant(SQUATTED, PASSWORD).ok).toBe(true);
  });

  it("revokes the squatter's password once the address is proved", async () => {
    const verified = signInWithVerifiedEmail({ email: SQUATTED, emailVerified: true });
    expect(verified.ok).toBe(true);

    const stolen = loginMerchant(SQUATTED, PASSWORD);
    expect(stolen.ok).toBe(false);

    // Existing bearer sessions for that account are gone too.
    const sessions = db()
      .prepare("SELECT COUNT(*) AS n FROM merchant_sessions WHERE merchant_id = (SELECT id FROM merchant_accounts WHERE email = ?)")
      .get(SQUATTED) as { n: number };
    expect(sessions.n).toBe(1); // only the session the verified sign-in just issued
  });

  it("still signs the proved owner in", () => {
    expect(signInWithVerifiedEmail({ email: SQUATTED, emailVerified: true }).ok).toBe(true);
  });
});

describe("merchant login throttle", () => {
  const TARGET = "locked@corp.example";

  beforeAll(() => {
    expect(signupMerchant({ storeName: "Locked Shop", email: TARGET, password: PASSWORD }).ok).toBe(true);
  });

  it("throttles one caller across many accounts before hashing", () => {
    const caller = "203.0.113.10";
    for (let i = 0; i < 45; i += 1) {
      expect(loginMerchant(`spray-${i}@corp.example`, "wrong", caller).ok).toBe(false);
    }
    const result = loginMerchant(TARGET, PASSWORD, caller);
    expect(result.ok).toBe(false);
    expect(result.ok ? "" : result.error).toMatch(/too many attempts/i);
  });

  it("lets the correct password through after a third party fails repeatedly", () => {
    for (let i = 0; i < 10; i += 1) {
      expect(loginMerchant(TARGET, "wrong").ok).toBe(false);
    }
    const result = loginMerchant(TARGET, PASSWORD);
    expect(result.ok).toBe(true);
  });
});
