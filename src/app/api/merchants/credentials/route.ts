import { apiError, json, preflightResponse, readJsonBody } from "@/lib/api";
import { bearerToken, resolveMerchantSession } from "@/lib/merchants";
import {
  createStoreCredential,
  credentialKeyConfigured,
  CredentialKeyError,
  listStoreCredentials,
} from "@/lib/credentials";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/**
 * Supplier credentials for the merchant's own shop, always masked. The ciphertext and the
 * plaintext secret are never part of a response, whatever the outcome.
 */
export async function GET(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    return json({
      credentials: listStoreCredentials(merchant.storeId),
      configured: credentialKeyConfigured(),
    });
  } catch (error) {
    console.error("GET /api/merchants/credentials failed", error);
    return apiError("We couldn't load your credentials. Please try again.", 500);
  }
}

/** Store one encrypted supplier secret. Without a usable key the feature is unavailable. */
export async function POST(request: Request) {
  const merchant = resolveMerchantSession(bearerToken(request));
  if (!merchant) return apiError("Sign in to your merchant account.", 401);
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.body;

    const result = createStoreCredential(merchant.storeId, {
      provider: typeof body.provider === "string" ? body.provider : "",
      label: typeof body.label === "string" ? body.label : "",
      secret: typeof body.secret === "string" ? body.secret : "",
    });
    if (!result.ok) return apiError(result.error, 400, result.fieldErrors);
    return json({ credential: result.value }, 201);
  } catch (error) {
    // A missing or malformed encryption key is an operator problem, not a bad request, and
    // the response body never repeats the key or the secret.
    if (error instanceof CredentialKeyError) {
      return apiError("Credential storage is not configured.", 503);
    }
    console.error("POST /api/merchants/credentials failed", error);
    return apiError("We couldn't store that credential. Please try again.", 500);
  }
}
