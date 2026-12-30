import { apiError, json, preflightResponse } from "@/lib/api";
import { getPolicy, isLeadSection } from "@/lib/policies";

export const dynamic = "force-dynamic";
export const OPTIONS = preflightResponse;

/*
 * The policy copy lives in src/lib/policies.ts, which the customer-facing policy page also reads.
 * This endpoint only formats it: the opening paragraph first, then each headed section as
 * "Heading. Body".
 */
export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const policy = getPolicy(slug);
  if (!policy) return apiError("We couldn't find that policy.", 404);

  return json({
    title: policy.title,
    updatedAt: policy.updatedAt,
    body: policy.sections.map((section) => (isLeadSection(section) ? section.body : `${section.heading}. ${section.body}`)),
  });
}
