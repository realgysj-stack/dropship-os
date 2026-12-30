import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ getSessionUser: vi.fn(), getStaffUser: vi.fn() }));

const { getSessionUser, getStaffUser } = await import("@/lib/auth");
const aiRoute = await import("@/app/api/admin/ai/route");
const knowledgeRoute = await import("@/app/api/admin/ai/knowledge/route");
const testRoute = await import("@/app/api/admin/ai/test/route");

const customer = { id: 2, email: "shopper@example.com", name: "Shopper", role: "customer" };

describe("admin AI routes require a staff role", () => {
  beforeEach(() => {
    vi.mocked(getSessionUser).mockReset();
    vi.mocked(getStaffUser).mockReset();
  });

  it("rejects anonymous callers with 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    vi.mocked(getStaffUser).mockResolvedValue(null);
    expect((await aiRoute.GET()).status).toBe(401);
  });

  it("rejects an authenticated non-staff session with 403 instead of serving config", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(customer);
    vi.mocked(getStaffUser).mockResolvedValue(null);
    expect((await aiRoute.GET()).status).toBe(403);
    expect((await knowledgeRoute.GET(new Request("http://localhost/api/admin/ai/knowledge"))).status).toBe(403);
    expect(
      (
        await testRoute.POST(
          new Request("http://localhost/api/admin/ai/test", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "shop" }),
          }),
        )
      ).status,
    ).toBe(403);
  });
});
