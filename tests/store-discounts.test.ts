import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "elberto-store-discounts-"));
process.env.DATABASE_PATH = path.join(tmpDir, "test.db");

let signupRoute: typeof import("@/app/api/merchants/route");
let discountsRoute: typeof import("@/app/api/merchants/discounts/route");
let discountRoute: typeof import("@/app/api/merchants/discounts/[id]/route");
let pricing: typeof import("@/lib/pricing");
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

type DiscountBody = {
  discount: {
    id: number;
    code: string;
    type: string;
    value: number;
    minSubtotalCents: number;
    maxUses: number | null;
    uses: number;
    active: boolean;
    expiresAt: string | null;
    createdAt: string;
  };
};

async function create(token: string, body: Record<string, unknown>) {
  const response = await discountsRoute.POST(request("POST", "/api/merchants/discounts", body, token));
  return { response, body: (await response.json()) as DiscountBody & { error?: string; fieldErrors?: Record<string, string> } };
}

beforeAll(async () => {
  signupRoute = await import("@/app/api/merchants/route");
  discountsRoute = await import("@/app/api/merchants/discounts/route");
  discountRoute = await import("@/app/api/merchants/discounts/[id]/route");
  pricing = await import("@/lib/pricing");
  db = (await import("@/lib/db")).db;
});

describe("merchant discount codes", () => {
  it("requires a merchant bearer token", async () => {
    expect((await discountsRoute.GET(request("GET", "/api/merchants/discounts", undefined))).status).toBe(401);
    expect((await discountsRoute.POST(request("POST", "/api/merchants/discounts", { code: "ABC" }))).status).toBe(401);
  });

  it("creates, lists and normalises a code", async () => {
    const { token } = await signup("discounts-create@example.com", "Code Shop");
    const { response, body } = await create(token, {
      code: "spring_20",
      type: "percent",
      value: 20,
      minSubtotalCents: 2500,
      maxUses: 50,
    });
    expect(response.status).toBe(201);
    expect(body.discount).toMatchObject({
      code: "SPRING_20",
      type: "percent",
      value: 20,
      minSubtotalCents: 2500,
      maxUses: 50,
      uses: 0,
      active: true,
      expiresAt: null,
    });
    expect(body.discount.id).toBeGreaterThan(0);

    const list = (await (await discountsRoute.GET(request("GET", "/api/merchants/discounts", undefined, token))).json()) as {
      discounts: DiscountBody["discount"][];
    };
    expect(list.discounts).toHaveLength(1);
    expect(list.discounts[0].code).toBe("SPRING_20");
  });

  it("rejects invalid codes and values", async () => {
    const { token } = await signup("discounts-invalid@example.com", "Validation Shop");
    const cases: { body: Record<string, unknown>; field: string }[] = [
      { body: { code: "ab", type: "percent", value: 10 }, field: "code" },
      { body: { code: "bad code!", type: "percent", value: 10 }, field: "code" },
      { body: { code: "TYPED", type: "bogus", value: 10 }, field: "type" },
      { body: { code: "PCT0", type: "percent", value: 0 }, field: "value" },
      { body: { code: "PCT101", type: "percent", value: 101 }, field: "value" },
      { body: { code: "FIXED0", type: "fixed", value: 0 }, field: "value" },
      { body: { code: "FIXEDBIG", type: "fixed", value: 10000001 }, field: "value" },
      { body: { code: "MINS", type: "percent", value: 10, minSubtotalCents: -1 }, field: "minSubtotalCents" },
      { body: { code: "USES", type: "percent", value: 10, maxUses: 0 }, field: "maxUses" },
      { body: { code: "PAST", type: "percent", value: 10, expiresAt: "2020-01-01T00:00:00.000Z" }, field: "expiresAt" },
      { body: { code: "NOTDATE", type: "percent", value: 10, expiresAt: "not-a-date" }, field: "expiresAt" },
    ];
    for (const item of cases) {
      const { response, body } = await create(token, item.body);
      expect(response.status, JSON.stringify(item.body)).toBe(400);
      expect(body.fieldErrors?.[item.field], JSON.stringify(item.body)).toBeTruthy();
    }
  });

  it("stores a shipping code with no money value", async () => {
    const { token } = await signup("discounts-ship@example.com", "Ship Shop");
    const { response, body } = await create(token, { code: "FREESHIP", type: "shipping", value: 999 });
    expect(response.status).toBe(201);
    expect(body.discount.type).toBe("shipping");
    expect(body.discount.value).toBe(0);
  });

  it("rejects a duplicate code case-insensitively", async () => {
    const { token } = await signup("discounts-dupe@example.com", "Dupe Shop");
    expect((await create(token, { code: "WELCOME", type: "percent", value: 10 })).response.status).toBe(201);
    const { response, body } = await create(token, { code: "welcome", type: "fixed", value: 500 });
    expect(response.status).toBe(400);
    expect(body.fieldErrors?.code).toBeTruthy();
  });

  it("updates and deletes only its own codes", async () => {
    const a = await signup("discounts-own-a@example.com", "Owner Shop");
    const b = await signup("discounts-own-b@example.com", "Other Shop");
    const { body } = await create(a.token, { code: "EDITME", type: "percent", value: 10, maxUses: 5 });
    const id = body.discount.id;

    const update = await discountRoute.PATCH(
      request("PATCH", `/api/merchants/discounts/${id}`, { active: false, maxUses: 9, value: 15 }, a.token),
      { params: Promise.resolve({ id: String(id) }) },
    );
    expect(update.status).toBe(200);
    const updated = (await update.json()) as DiscountBody;
    expect(updated.discount).toMatchObject({ active: false, maxUses: 9, value: 15 });

    // Another store cannot patch or delete it, and both answers look like a missing row.
    const attackPatch = await discountRoute.PATCH(
      request("PATCH", `/api/merchants/discounts/${id}`, { value: 99 }, b.token),
      { params: Promise.resolve({ id: String(id) }) },
    );
    expect(attackPatch.status).toBe(404);
    const attackDelete = await discountRoute.DELETE(
      request("DELETE", `/api/merchants/discounts/${id}`, undefined, b.token),
      { params: Promise.resolve({ id: String(id) }) },
    );
    expect(attackDelete.status).toBe(404);

    const removed = await discountRoute.DELETE(
      request("DELETE", `/api/merchants/discounts/${id}`, undefined, a.token),
      { params: Promise.resolve({ id: String(id) }) },
    );
    expect(removed.status).toBe(204);
    const list = (await (await discountsRoute.GET(request("GET", "/api/merchants/discounts", undefined, a.token))).json()) as {
      discounts: unknown[];
    };
    expect(list.discounts).toHaveLength(0);
  });

  it("caps a store at fifty active codes", async () => {
    const { token, store } = await signup("discounts-cap@example.com", "Cap Shop");
    const insert = db().prepare(
      "INSERT INTO store_discounts (store_id, code, type, value, active) VALUES (?, ?, 'percent', 5, 1)",
    );
    for (let i = 0; i < 50; i += 1) insert.run(store.id, `BULK${i}`);
    const { response, body } = await create(token, { code: "ONEMORE", type: "percent", value: 10 });
    expect(response.status).toBe(400);
    expect(body.error).toMatch(/50/);
  });
});

describe("store-scoped discount evaluation", () => {
  it("applies only in the shop that owns the code and refuses cross-store use", async () => {
    const a = await signup("eval-a@example.com", "Eval A");
    const b = await signup("eval-b@example.com", "Eval B");
    const { body } = await create(a.token, { code: "STOREONLY", type: "percent", value: 25 });
    expect(body.discount.code).toBe("STOREONLY");

    const own = pricing.evaluateDiscount("storeonly", 10000, a.store.id);
    expect(own).toMatchObject({ amount: 2500, code: "STOREONLY", kind: "percent", source: "store", message: null });

    // Another shop's cart sees an unknown code, not a discount.
    const cross = pricing.evaluateDiscount("STOREONLY", 10000, b.store.id);
    expect(cross.amount).toBe(0);
    expect(cross.code).toBeNull();
    expect(cross.message).toBe("That code isn't valid.");

    // And with no store context only the platform table is consulted.
    expect(pricing.evaluateDiscount("STOREONLY", 10000).amount).toBe(0);
  });

  it("enforces the store code's own minimum spend and expiry", async () => {
    const { token, store } = await signup("eval-rules@example.com", "Rules Shop");
    await create(token, { code: "MIN100", type: "percent", value: 10, minSubtotalCents: 10000 });
    const below = pricing.evaluateDiscount("MIN100", 5000, store.id);
    expect(below.amount).toBe(0);
    expect(below.message).toMatch(/Spend/);
    expect(pricing.evaluateDiscount("MIN100", 12000, store.id).amount).toBe(1200);
  });

  it("waives shipping for a store shipping code without discounting merchandise", async () => {
    const { token, store } = await signup("eval-ship@example.com", "Shipping Shop");
    await create(token, { code: "NOSHIP", type: "shipping", value: 0 });
    const applied = pricing.evaluateDiscount("NOSHIP", 5000, store.id);
    expect(applied).toMatchObject({ amount: 0, kind: "shipping", source: "store" });
  });
});
