import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, resolveMerchantSession } from "@/lib/merchants";
import { issuesToFieldErrors, readStoreLayout, resetStoreLayout, saveStoreLayout } from "@/lib/store-layout";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * The merchant's own storefront layout. The store is derived from the bearer token, so no
 * request can read or write another shop's page.
 */
export async function GET(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    return json({ layout: readStoreLayout(merchant.storeId) });
  } catch (error) {
    console.error("GET /api/merchants/layout failed", error);
    return apiError("We couldn't load your page. Please try again.", 500);
  }
}

/** Replace the layout with a validated document. Invalid fields are named, nothing is written. */
export async function PUT(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const result = saveStoreLayout(merchant.storeId, parsed.body);
    if (!result.ok) {
      return apiError("Check the highlighted fields.", 400, issuesToFieldErrors(result.issues));
    }
    return json({ layout: result.layout });
  } catch (error) {
    console.error("PUT /api/merchants/layout failed", error);
    return apiError("We couldn't save your page. Please try again.", 500);
  }
}

/** Drop the custom page and fall back to the default storefront. */
export async function DELETE(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    return json({ layout: resetStoreLayout(merchant.storeId) });
  } catch (error) {
    console.error("DELETE /api/merchants/layout failed", error);
    return apiError("We couldn't reset your page. Please try again.", 500);
  }
}
