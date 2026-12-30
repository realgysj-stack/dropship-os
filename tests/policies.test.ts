import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-policies-"));
process.env.DATABASE_PATH = path.join(tmpDir, "policies.db");

const { ALL_POLICIES, POLICY_SLUGS, getPolicy, policyFactsBlock, isLeadSection, POLICY_FLAT_SHIPPING_CENTS } =
  await import("@/lib/policies");
const { GET } = await import("@/app/api/policies/[slug]/route");

const SLUGS = ["shipping", "returns", "sourcing", "contact", "privacy", "terms"];

function callRoute(slug: string) {
  return GET(new Request(`http://localhost/api/policies/${slug}`), {
    params: Promise.resolve({ slug }),
  });
}

beforeAll(() => {
  expect(getPolicy("shipping")).toBeTruthy();
});

describe("policy module", () => {
  it("exports the six published slugs in page order", () => {
    expect(POLICY_SLUGS).toEqual(SLUGS);
    expect(ALL_POLICIES.map((policy) => policy.slug)).toEqual(SLUGS);
  });

  it("returns a document with title, updatedAt and headings for every slug", () => {
    for (const slug of SLUGS) {
      const policy = getPolicy(slug);
      expect(policy, slug).toBeTruthy();
      expect(policy!.slug).toBe(slug);
      expect(policy!.title.length).toBeGreaterThan(0);
      expect(policy!.updatedAt).toBe("2026-12-01T00:00:00.000Z");
      expect(policy!.sections.length).toBeGreaterThan(1);
      for (const section of policy!.sections) {
        expect(typeof section.heading).toBe("string");
        expect(section.body.length).toBeGreaterThan(0);
      }
      // The opening paragraph is a headingless lead section, the rest are headed.
      expect(isLeadSection(policy!.sections[0])).toBe(true);
      for (const section of policy!.sections.slice(1)) {
        expect(isLeadSection(section)).toBe(false);
      }
    }
  });

  it("returns null for an unknown slug", () => {
    expect(getPolicy("nope")).toBeNull();
    expect(getPolicy("")).toBeNull();
  });
});

describe("GET /api/policies/[slug]", () => {
  it("keeps the published response body for each slug", async () => {
    for (const slug of SLUGS) {
      const response = await callRoute(slug);
      expect(response.status, slug).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/json");

      const payload = (await response.json()) as { title: string; updatedAt: string; body: string[] };
      const policy = getPolicy(slug)!;

      expect(Object.keys(payload).sort()).toEqual(["body", "title", "updatedAt"]);
      expect(payload.title).toBe(policy.title);
      expect(payload.updatedAt).toBe("2026-12-01T00:00:00.000Z");
      expect(payload.body).toHaveLength(policy.sections.length);
      expect(payload.body[0]).toBe(policy.sections[0].body);
      payload.body.slice(1).forEach((paragraph, index) => {
        const section = policy.sections[index + 1];
        expect(paragraph).toBe(`${section.heading}. ${section.body}`);
      });
    }
  });

  it("returns the exact pre-refactor body for shipping", async () => {
    const response = await callRoute("shipping");
    expect(await response.json()).toEqual({
      title: "Shipping",
      updatedAt: "2026-12-01T00:00:00.000Z",
      body: [
        "Every order is routed to the warehouse that can reach you fastest, then shipped with a tracked carrier.",
        "Delivery windows. US orders typically arrive in 3-5 business days. UK and EU orders in 4-8 business days. Rest of world 6-12 business days. Handing time is under 24 hours on business days.",
        "Costs. Free standard shipping on orders over $75. Below that a flat $6.95 applies. Express options are quoted at checkout where the supplier supports them.",
        "Tracking. A tracking number is emailed as soon as the supplier dispatches. You can also track any order from the Track order page using your order number and email.",
        "Customs. Duties and import taxes for non-domestic shipments are the responsibility of the recipient unless collected at checkout.",
      ],
    });
  });

  it("returns the exact pre-refactor body for returns", async () => {
    const response = await callRoute("returns");
    const payload = (await response.json()) as { body: string[] };
    expect(payload.body).toEqual([
      "If something isn't right, we'll fix it. Thirty days, no interrogation.",
      "The window. Return any unused item in its original packaging within 30 days of delivery for a full refund or exchange.",
      "How to start. Email support with your order number and a photo if the item arrived damaged. We issue a prepaid label within one business day.",
      "Refund timing. Refunds are issued to the original payment method within 3-5 business days of the returned item being scanned by the carrier.",
      "Exceptions. Personal care items that have been opened, and final-sale items, can't be returned for hygiene reasons.",
    ]);
  });

  it("404s with the same error shape for an unknown slug", async () => {
    const response = await callRoute("nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "We couldn't find that policy." });
  });
});

describe("policyFactsBlock", () => {
  const facts = policyFactsBlock();

  it("carries the shipping window, return window and flat rate", () => {
    expect(facts).toContain("3-5 business days");
    expect(facts).toContain("6-12 business days");
    expect(facts).toContain("30 days of delivery");
    expect(facts).toContain(`$${(POLICY_FLAT_SHIPPING_CENTS / 100).toFixed(2)}`);
    expect(facts).toContain("$6.95");
  });

  it("names the exclusions, the label policy and the support address", () => {
    expect(facts).toContain("final-sale");
    expect(facts).toContain("prepaid label");
    expect(facts).toContain("support@elbertostore.com");
    expect(facts).toContain("Contact policy");
  });

  it("contains no markdown characters", () => {
    for (const character of ["*", "_", "`", "#", "[", "]", "|", "<", ">", "~"]) {
      expect(facts.includes(character), character).toBe(false);
    }
    for (const line of facts.split("\n")) {
      expect(line.trimStart().startsWith("- ")).toBe(false);
      expect(line.trimStart().startsWith("1. ")).toBe(false);
    }
  });

  it("is stable across calls", () => {
    expect(policyFactsBlock()).toBe(facts);
  });
});

describe("no policy copy outside the module", () => {
  const read = (relative: string) => fs.readFileSync(path.join(process.cwd(), relative), "utf8");

  const consumers = [
    "src/app/api/policies/[slug]/route.ts",
    "src/app/(shop)/policies/[slug]/page.tsx",
  ];

  it("consumers import the shared module instead of holding the copy", () => {
    for (const file of consumers) {
      const source = read(file);
      expect(source, file).toContain("@/lib/policies");
      for (const policy of ALL_POLICIES) {
        for (const section of policy.sections) {
          expect(source.includes(section.body), `${file} duplicates ${policy.slug}/${section.heading}`).toBe(false);
        }
      }
    }
  });

  it("the route holds no delivery or return promises of its own", () => {
    const route = read(consumers[0]);
    expect(route.length).toBeGreaterThan(0);
    for (const phrase of ["business days", "30 days", "6.95", "prepaid label", "final-sale"]) {
      expect(route.includes(phrase), phrase).toBe(false);
    }
  });
});
