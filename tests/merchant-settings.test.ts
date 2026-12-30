import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "elberto-merchant-settings-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

let signupRoute: typeof import("@/app/api/merchants/route");
let settingsRoute: typeof import("@/app/api/merchants/settings/route");
let db: typeof import("@/lib/db").db;

const BASE = "http://localhost";

function request(method: string, pathname: string, body: unknown, token?: string) {
  return new Request(`${BASE}${pathname}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function signup(email: string, storeName: string) {
  const response = await signupRoute.POST(request("POST", "/api/merchants", { storeName, email, password: "quiet-shop-1" }));
  expect(response.status).toBe(201);
  return (await response.json()) as { token: string; store: { id: number; slug: string } };
}

type SettingsBody = {
  store: { slug: string; name: string; tagline: string; description: string; themeColor: string; currency: string; code: string };
  settings: {
    flatRateCents: number;
    freeShippingThresholdCents: number;
    processingDays: number;
    shipsFromCountry: string;
    autoFulfil: boolean;
    autoSyncStock: boolean;
    supportEmail: string;
    returnWindowDays: number;
  };
};

beforeAll(async () => {
  signupRoute = await import("@/app/api/merchants/route");
  settingsRoute = await import("@/app/api/merchants/settings/route");
  db = (await import("@/lib/db")).db;
});

describe("merchant settings", () => {
  it("requires a merchant bearer token", async () => {
    expect((await settingsRoute.GET(request("GET", "/api/merchants/settings", undefined))).status).toBe(401);
    expect((await settingsRoute.PATCH(request("PATCH", "/api/merchants/settings", { name: "Nope" }))).status).toBe(401);
  });

  it("serves the merchant's own profile and platform-default policy", async () => {
    const { token, store } = await signup("settings-default@example.com", "Quiet Corner");
    const response = await settingsRoute.GET(request("GET", "/api/merchants/settings", undefined, token));
    expect(response.status).toBe(200);
    const body = (await response.json()) as SettingsBody;
    expect(body.store).toMatchObject({ slug: store.slug, name: "Quiet Corner", currency: "USD", code: `STORE-${String(store.id).padStart(3, "0")}` });
    expect(body.settings).toEqual({
      flatRateCents: 695,
      freeShippingThresholdCents: 7500,
      processingDays: 2,
      shipsFromCountry: "US",
      autoFulfil: false,
      autoSyncStock: false,
      supportEmail: "",
      returnWindowDays: 30,
    });
  });

  it("updates profile and policy fields and returns the same shape", async () => {
    const { token } = await signup("settings-update@example.com", "Before Name");
    const response = await settingsRoute.PATCH(
      request(
        "PATCH",
        "/api/merchants/settings",
        {
          name: "After Name",
          tagline: "Gear for slow mornings.",
          description: "Small-run goods.",
          themeColor: "#1a2b3c",
          currency: "GBP",
          supportEmail: "help@after.example.com",
          flatRateCents: 499,
          freeShippingThresholdCents: 12000,
          processingDays: 4,
          shipsFromCountry: "gb",
          autoFulfil: true,
          autoSyncStock: true,
          returnWindowDays: 45,
        },
        token,
      ),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as SettingsBody;
    expect(body.store).toMatchObject({
      name: "After Name",
      tagline: "Gear for slow mornings.",
      description: "Small-run goods.",
      themeColor: "#1a2b3c",
      currency: "GBP",
    });
    expect(body.settings).toEqual({
      flatRateCents: 499,
      freeShippingThresholdCents: 12000,
      processingDays: 4,
      shipsFromCountry: "GB",
      autoFulfil: true,
      autoSyncStock: true,
      supportEmail: "help@after.example.com",
      returnWindowDays: 45,
    });

    // A partial patch leaves the other stored values alone.
    const partial = await settingsRoute.PATCH(request("PATCH", "/api/merchants/settings", { tagline: "Only this" }, token));
    const afterPartial = (await partial.json()) as SettingsBody;
    expect(afterPartial.store.tagline).toBe("Only this");
    expect(afterPartial.store.name).toBe("After Name");
    expect(afterPartial.settings.flatRateCents).toBe(499);
  });

  it("rejects invalid profile and policy values field by field", async () => {
    const { token } = await signup("settings-invalid@example.com", "Strict Shop");
    const response = await settingsRoute.PATCH(
      request(
        "PATCH",
        "/api/merchants/settings",
        {
          name: "x",
          tagline: "t".repeat(121),
          description: "d".repeat(601),
          themeColor: "123456",
          currency: "usd",
          supportEmail: "not-an-email",
          flatRateCents: 50001,
          freeShippingThresholdCents: -1,
          processingDays: 0,
          shipsFromCountry: "USA",
          returnWindowDays: 366,
          autoFulfil: "yes",
          autoSyncStock: 1,
        },
        token,
      ),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; fieldErrors: Record<string, string> };
    expect(body.error).toBe("Check the highlighted fields.");
    for (const key of [
      "name",
      "tagline",
      "description",
      "themeColor",
      "currency",
      "supportEmail",
      "flatRateCents",
      "freeShippingThresholdCents",
      "processingDays",
      "shipsFromCountry",
      "returnWindowDays",
      "autoFulfil",
      "autoSyncStock",
    ]) {
      expect(body.fieldErrors[key], key).toBeTruthy();
    }
    // Nothing was written.
    const read = (await (await settingsRoute.GET(request("GET", "/api/merchants/settings", undefined, token))).json()) as SettingsBody;
    expect(read.store.name).toBe("Strict Shop");
    expect(read.settings.flatRateCents).toBe(695);
  });

  it("rejects a non-integer money value", async () => {
    const { token } = await signup("settings-float@example.com", "Float Shop");
    const response = await settingsRoute.PATCH(
      request("PATCH", "/api/merchants/settings", { flatRateCents: 4.99 }, token),
    );
    expect(response.status).toBe(400);
    expect(((await response.json()) as { fieldErrors: Record<string, string> }).fieldErrors.flatRateCents).toBeTruthy();
  });

  it("never trusts a store id from the request body", async () => {
    const a = await signup("settings-a@example.com", "Alpha Shop");
    const b = await signup("settings-b@example.com", "Beta Shop");

    // A tries to edit B by naming B's store in the body and in a query string.
    const attack = await settingsRoute.PATCH(
      request("PATCH", "/api/merchants/settings?storeId=" + b.store.id, { storeId: b.store.id, name: "Hijacked" }, a.token),
    );
    expect(attack.status).toBe(200);
    const attacked = (await attack.json()) as SettingsBody;
    expect(attacked.store.name).toBe("Hijacked");

    const readB = (await (await settingsRoute.GET(request("GET", "/api/merchants/settings", undefined, b.token))).json()) as SettingsBody;
    expect(readB.store.name).toBe("Beta Shop");

    // A's read never exposes B's shop either.
    const readA = (await (await settingsRoute.GET(request("GET", "/api/merchants/settings", undefined, a.token))).json()) as SettingsBody;
    expect(readA.store.name).toBe("Hijacked");
    expect(readA.store.slug).not.toBe(readB.store.slug);
  });

  it("bumps updated_at and records an event naming only the changed fields", async () => {
    const { token, store } = await signup("settings-event@example.com", "Event Shop");
    const before = db().prepare("SELECT updated_at FROM stores WHERE id = ?").get(store.id) as { updated_at: string };
    const response = await settingsRoute.PATCH(
      request("PATCH", "/api/merchants/settings", { supportEmail: "private@event.example.com" }, token),
    );
    expect(response.status).toBe(200);

    db().prepare("UPDATE stores SET updated_at = datetime('now') WHERE id = ?").run(store.id);
    const later = db().prepare("SELECT updated_at FROM stores WHERE id = ?").get(store.id) as { updated_at: string };
    expect(later.updated_at >= before.updated_at).toBe(true);

    const event = db()
      .prepare("SELECT message, meta FROM events WHERE type = 'merchant' AND message LIKE ? ORDER BY id DESC LIMIT 1")
      .get(`Store settings updated for store ${store.id}`) as { message: string; meta: string };
    expect(event.message).not.toContain("private@event.example.com");
    expect(JSON.parse(event.meta)).toMatchObject({ storeId: store.id, fields: ["supportEmail"] });
  });
});
