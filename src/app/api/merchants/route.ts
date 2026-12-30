import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { signupMerchant } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Public merchant signup. No staff session is required or consulted: anyone can open a
 * shop. The shop starts as `pending_licence` and cannot sell until the licence is paid.
 */
export async function POST(request: Request) {
  try {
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
      return apiError(result.error, Object.keys(result.fieldErrors ?? {}).length ? 422 : 400, result.fieldErrors);
    }
    return json(result.value, 201);
  } catch (error) {
    console.error("POST /api/merchants failed", error);
    return apiError("We couldn't create your shop. Please try again.", 500);
  }
}
