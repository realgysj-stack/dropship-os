import { describe, expect, it } from "vitest";
import { preflightResponse } from "@/lib/api";

describe("API CORS methods", () => {
  it("allows PUT so the browser can save merchant storefront layouts", () => {
    const response = preflightResponse();
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("PUT");
  });

  it("keeps the storefront origin explicit", () => {
    const response = preflightResponse();
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("https://realgysj-stack.github.io");
  });
});
