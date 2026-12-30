import { apiError, json, noContent, preflightResponse, readJsonBody } from "@/lib/api";
import { verifyFirebaseIdToken } from "@/lib/firebase/verify";
import { bearerToken, loginMerchant, logoutMerchant, signInWithVerifiedEmail } from "@/lib/merchants";
import { callerFromHeaders } from "@/lib/request";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/** Messages the client can act on: an expired token just needs a fresh sign-in. */
const EXPIRED_MESSAGE = "That sign-in has expired. Please sign in again.";
const UNVERIFIED_MESSAGE = "We couldn't verify that sign-in.";

/**
 * Merchant sign-in. Returns the bearer token the workshop stores client-side.
 *
 * Two body shapes are accepted and both answer with the same JSON, so the client needs no
 * special case: `{ email, password }` for the password flow, and `{ idToken, storeName?, name? }`
 * for a Firebase sign-in. In the token flow the email comes from the verified token alone —
 * any email, uid or name in the body is ignored — and no session exists until verification
 * has succeeded.
 */
export async function POST(request: Request) {
  try {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) return parsed.response;
    const { email, password, idToken, storeName, name } = parsed.body;

    const token = typeof idToken === "string" ? idToken.trim() : "";
    const hasPassword = typeof password === "string" && password.length > 0;

    // Ambiguous intent is refused rather than guessed at: one body, one way to sign in.
    if (token && hasPassword) return apiError("Send either a password or an ID token, not both.", 400);

    if (token) {
      const verified = await verifyFirebaseIdToken(token);
      if (!verified.ok) {
        // Never echo the reason or any claim back: only whether a retry can help.
        return apiError(verified.reason === "expired" ? EXPIRED_MESSAGE : UNVERIFIED_MESSAGE, 401);
      }
      // The session is tied to the verified email. A token without one (for example a
      // phone-only account) cannot identify a merchant, so it is refused.
      if (!verified.claims.email) return apiError(UNVERIFIED_MESSAGE, 401);

      const signedIn = signInWithVerifiedEmail({
        email: verified.claims.email,
        name: verified.claims.name ?? undefined,
        storeName: typeof storeName === "string" ? storeName : undefined,
        // Carried through so an unverified address cannot claim an existing shop.
        emailVerified: verified.claims.emailVerified,
      });
      if (!signedIn.ok) return apiError(signedIn.error, 500);
      return json(signedIn.value);
    }

    const result = loginMerchant(
      typeof email === "string" ? email : "",
      typeof password === "string" ? password : "",
      callerFromHeaders(request.headers),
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
    return noContent();
  } catch (error) {
    console.error("DELETE /api/merchants/session failed", error);
    return apiError("We couldn't sign you out. Please try again.", 500);
  }
}
