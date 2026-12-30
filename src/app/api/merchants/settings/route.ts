import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, resolveMerchantSession } from "@/lib/merchants";
import { readMerchantSettings, updateMerchantSettings } from "@/lib/merchant-settings";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * The merchant's storefront profile and commercial policy. The store is derived from the
 * bearer token, so no request can ask for another shop's settings.
 */
export async function GET(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const result = readMerchantSettings(merchant);
    if (!result.ok) return apiError(result.error, result.notFound ? 404 : 500, result.fieldErrors);
    return json(result.value);
  } catch (error) {
    console.error("GET /api/merchants/settings failed", error);
    return apiError("We couldn't load your settings. Please try again.", 500);
  }
}

/** Update any subset of profile and policy fields. Never accepts a store id. */
export async function PATCH(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const result = updateMerchantSettings(merchant, parsed.body);
    if (!result.ok) {
      return apiError(result.error, result.notFound ? 404 : 400, result.fieldErrors);
    }
    return json(result.value);
  } catch (error) {
    console.error("PATCH /api/merchants/settings failed", error);
    return apiError("We couldn't save your settings. Please try again.", 500);
  }
}
