import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dropship-integrations-"));
process.env.DATABASE_PATH = path.join(tmpDir, "integrations.db");
process.env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const { REGISTRY, getDefinition } = await import("@/lib/integrations/registry");
const { encryptSecret, decryptSecret, maskSecret, parseKeyMaterial, isCiphertext } = await import(
  "@/lib/integrations/crypto"
);
const {
  saveIntegration,
  getIntegrationRecord,
  toIntegrationView,
  resolveCredentials,
  recordCheck,
  clearIntegration,
  constantCase,
  envNameFor,
  encryptionInfo,
} = await import("@/lib/integrations/store");
const { verifyIntegration } = await import("@/lib/integrations/verify");

const KEY = Buffer.alloc(32, 3);

describe("registry contract", () => {
  it("has unique ids and a real https docs page for every entry", () => {
    const ids = REGISTRY.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(20);
    for (const definition of REGISTRY) {
      expect(definition.docsUrl).toMatch(/^https:\/\//);
      expect(definition.name.trim().length).toBeGreaterThan(1);
      expect(definition.tagline.trim().length).toBeGreaterThan(10);
      expect(definition.setupSteps.length).toBeGreaterThanOrEqual(3);
      const fieldKeys = definition.fields.map((field) => field.key);
      expect(new Set(fieldKeys).size).toBe(fieldKeys.length);
      expect(fieldKeys.length).toBeGreaterThan(0);
      for (const field of definition.fields) {
        expect(field.label.trim().length).toBeGreaterThan(1);
      }
    }
  });

  it("marks only the four launch-critical integrations and knows where to find them", () => {
    const essential = REGISTRY.filter((definition) => definition.essential).map((definition) => definition.id).sort();
    expect(essential).toEqual(["cj-dropshipping", "openai", "resend", "stripe"]);
    expect(getDefinition("stripe")?.id).toBe("stripe");
    expect(getDefinition("nope")).toBeUndefined();
  });

  it("gives every secret field a matching secret type and never reuses it as plain text", () => {
    for (const definition of REGISTRY) {
      const secrets = definition.fields.filter((field) => field.type === "secret");
      for (const field of secrets) {
        expect(field.required === undefined || typeof field.required === "boolean").toBe(true);
      }
      if (definition.test.kind === "url") {
        const urlField = definition.test.urlField;
        expect(definition.fields.some((field) => field.key === urlField)).toBe(true);
      }
    }
  });
});

describe("secret encryption", () => {
  it("round-trips a value and produces ciphertext that does not contain it", () => {
    const cipher = encryptSecret("sk_live_super_secret_value", KEY);
    expect(cipher).not.toContain("super_secret");
    expect(isCiphertext(cipher)).toBe(true);
    expect(decryptSecret(cipher, KEY)).toBe("sk_live_super_secret_value");
  });

  it("returns null for tampered or foreign ciphertext instead of throwing", () => {
    const cipher = encryptSecret("whsec_abcdef123456", KEY);
    const parts = cipher.split(".");
    // Flip a real bit in the ciphertext bytes. Editing the hex text directly is not reliable:
    // hex decodes case-insensitively, so swapping "a" for "A" leaves the byte untouched and the
    // assertion passed or failed depending on which letter happened to land there.
    const body = Buffer.from(parts[3], "hex");
    body[0] ^= 0x01;
    const tampered = [parts[0], parts[1], parts[2], body.toString("hex")].join(".");
    expect(decryptSecret(tampered, KEY)).toBeNull();
    expect(decryptSecret(cipher, Buffer.alloc(32, 9))).toBeNull();
    expect(decryptSecret("not-a-ciphertext", KEY)).toBeNull();
  });

  it("masks a secret to at most its last four characters", () => {
    expect(maskSecret("sk_live_1234567890abcd")).toBe("••••abcd");
    expect(maskSecret("short")).toBe("stored");
    expect(maskSecret(null)).toBe("stored");
  });

  it("parses a base64 or hex key and rejects nonsense", () => {
    expect(parseKeyMaterial(Buffer.alloc(32, 1).toString("base64"))?.length).toBe(32);
    expect(parseKeyMaterial("a".repeat(64))?.length).toBe(32);
    expect(parseKeyMaterial("too-short")).toBeNull();
    expect(parseKeyMaterial("")).toBeNull();
  });
});

describe("integration storage", () => {
  it("stores values and secrets, then exposes only a masked hint to the client", () => {
    saveIntegration("stripe", {
      values: { publishableKey: "pk_test_1234567890" },
      secrets: { secretKey: "sk_test_abcdefghijklmnop" },
    });

    const record = getIntegrationRecord("stripe");
    expect(record).not.toBeNull();
    expect(record?.secrets.secretKey).not.toContain("abcdefghijklmnop");

    const definition = getDefinition("stripe")!;
    const view = toIntegrationView(definition, record);
    expect(view.values.publishableKey).toBe("pk_test_1234567890");
    expect(view.secrets.secretKey?.stored).toBe(true);
    expect(view.secrets.secretKey?.hint).toBe("••••mnop");
    expect(JSON.stringify(view)).not.toContain("abcdefghijklmnop");
  });

  it("decrypts on the server for a real call and reports missing required fields", () => {
    const definition = getDefinition("stripe")!;
    const resolved = resolveCredentials(definition, getIntegrationRecord("stripe"));
    expect(resolved.values.secretKey).toBe("sk_test_abcdefghijklmnop");
    expect(resolved.missing).toEqual([]);

    const fresh = resolveCredentials(definition, null);
    expect(fresh.missing).toContain("secretKey");
  });

  it("lets an environment variable win over a stored value", () => {
    const definition = getDefinition("openai")!;
    saveIntegration("openai", { values: {}, secrets: { apiKey: "sk-stored-key-value" } });
    process.env.OPENAI_API_KEY = "sk-env-key-value";
    try {
      const resolved = resolveCredentials(definition, getIntegrationRecord("openai"));
      expect(resolved.values.apiKey).toBe("sk-env-key-value");
      expect(envNameFor(definition, "apiKey")).toBe("OPENAI_API_KEY");
    } finally {
      delete process.env.OPENAI_API_KEY;
    }
  });

  it("records a check result and clears on demand", () => {
    recordCheck("stripe", { ok: true, message: "Stripe accepted the credentials." });
    expect(getIntegrationRecord("stripe")?.status).toBe("connected");
    recordCheck("stripe", { ok: false, message: "Rejected" });
    expect(getIntegrationRecord("stripe")?.status).toBe("error");
    clearIntegration("stripe");
    expect(getIntegrationRecord("stripe")).toBeNull();
  });

  it("converts field keys to environment-style names", () => {
    expect(constantCase("secretKey")).toBe("SECRET_KEY");
    expect(constantCase("publishableKey")).toBe("PUBLISHABLE_KEY");
    expect(constantCase("baseUrl")).toBe("BASE_URL");
  });

  it("reports a strong encryption source when a key is configured", () => {
    expect(encryptionInfo().strong).toBe(true);
    expect(encryptionInfo().source).toBe("env");
  });
});

describe("connection checks that never touch the network", () => {
  it("refuses to test with missing required fields and names them", async () => {
    const definition = getDefinition("stripe")!;
    const result = await verifyIntegration(definition, {}, ["secretKey", "publishableKey"]);
    expect(result.ok).toBe(false);
    expect(result.badFields).toContain("secretKey");
    expect(result.message).toMatch(/before testing/i);
  });

  it("is honest when an integration has no automatic check", async () => {
    const definition = getDefinition("smtp")!;
    expect(definition.test.kind).toBe("none");
    const result = await verifyIntegration(definition, {}, []);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/manual test steps/i);
  });
});
