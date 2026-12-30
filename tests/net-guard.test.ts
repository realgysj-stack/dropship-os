import { describe, expect, it } from "vitest";
import { isPublicHttpsUrl } from "@/lib/net-guard";

describe("outbound URL guard", () => {
  it("accepts public https endpoints", () => {
    expect(isPublicHttpsUrl("https://api.stripe.com/v1/balance")).toBe(true);
    expect(isPublicHttpsUrl("https://example.co.uk/hook")).toBe(true);
  });

  it("refuses plain http, credentials and non-http schemes", () => {
    expect(isPublicHttpsUrl("http://example.com")).toBe(false);
    expect(isPublicHttpsUrl("https://user:pass@example.com")).toBe(false);
    expect(isPublicHttpsUrl("file:///etc/passwd")).toBe(false);
    expect(isPublicHttpsUrl("not a url")).toBe(false);
  });

  it("refuses loopback, metadata and private addresses", () => {
    for (const url of [
      "https://localhost:3000",
      "https://127.0.0.1",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.5",
      "https://192.168.1.10",
      "https://172.16.4.2",
      "https://[::1]",
      "https://service.internal",
    ]) {
      expect(isPublicHttpsUrl(url), url).toBe(false);
    }
  });
});
