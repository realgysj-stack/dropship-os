import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, loginMerchant, logoutMerchant } from "@/lib/merchants";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Merchant sign-in. Returns the bearer token the workshop stores client-side. */
export async function POST(request: Request) {
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { email, password } = parsed.body;
    const result = loginMerchant(
      typeof email === "string" ? email : "",
      typeof password === "string" ? password : "",
    );
    if (!result.ok) return apiError(result.error, 401);
    return json(result.value);
  } catch (error) {
    console.error("POST /api/merchants/session failed", error);
    return apiError("We couldn't sign you in. Please try again.", 500);
  }
}

/** Sign out: the token is deleted server-side, so a copied token stops working. */
export async function DELETE(request: Request) {
  try {
    logoutMerchant(bearerToken(request));
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("DELETE /api/merchants/session failed", error);
    return apiError("We couldn't sign you out. Please try again.", 500);
  }
}
