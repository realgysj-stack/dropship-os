import { isIP } from "node:net";
import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { signupMerchant, signupRateLimited } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Public merchant signup. No staff session is required or consulted: anyone can open a
 * shop. The shop starts as `pending_licence` and cannot sell until the licence is paid.
 */
export async function POST(request: Request) {
  try {
    // Only a well-formed address may mint a fresh bucket; junk headers share one, so a
    // caller cannot escape the limit by rotating values.
    const hops = (request.headers.get("x-forwarded-for") ?? "").split(",").map((hop) => hop.trim()).filter(Boolean);
    const forwarded = hops.length > 0 && hops.every((hop) => isIP(hop) !== 0) ? hops[0] : "";
    const caller = forwarded || (isIP(request.headers.get("x-real-ip")?.trim() ?? "") !== 0 ? request.headers.get("x-real-ip")!.trim() : "");
    if (signupRateLimited(caller)) {
      return apiError("Too many shops opened from here. Try again in a few minutes.", 429);
    }
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { storeName, email, password, name } = parsed.body;

    const result = signupMerchant({
      storeName: typeof storeName === "string" ? storeName : "",
      email: typeof email === "string" ? email : "",
      password: typeof password === "string" ? password : "",
      name: typeof name === "string" ? name : "",
    });
    if (!result.ok) {
      // Field errors are the caller's fault (422); anything else came from our side (500).
      return apiError(result.error, Object.keys(result.fieldErrors ?? {}).length ? 422 : 500, result.fieldErrors);
    }
    return json(result.value, 201);
  } catch (error) {
    console.error("POST /api/merchants failed", error);
    return apiError("We couldn't create your shop. Please try again.", 500);
  }
}
