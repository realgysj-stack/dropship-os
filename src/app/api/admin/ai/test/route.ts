import { getSessionUser, getStaffUser } from "@/lib/auth";
import { resolveAssistantModel, type AssistantRole } from "@/lib/ai/config";
import { chatComplete } from "@/lib/ai/client";

export const dynamic = "force-dynamic";

/**
 * Round-trip check for a saved configuration. It sends one tiny prompt and reports what happened in
 * words an admin can act on. It never returns the key, the vendor's error body, or the base URL.
 */
export async function POST(request: Request): Promise<Response> {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to test assistant models." }, { status: 401 });
  // Authentication is not authorisation: only staff roles may run model checks.
  if (!(await getStaffUser())) return Response.json({ error: "Staff access only." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON body with a role." }, { status: 400 });
  }
  const role = (body as { role?: unknown } | null)?.role;
  if (role !== "shop" && role !== "builder") {
    return Response.json({ error: "Choose the shop or the builder assistant." }, { status: 400 });
  }

  const model = resolveAssistantModel(role as AssistantRole);
  if (!model) {
    return Response.json({
      ok: false,
      message: "This assistant is set to local, or its key is missing. Save a provider and key first.",
    });
  }

  const result = await chatComplete({
    protocol: model.protocol,
    baseUrl: model.baseUrl,
    apiKey: model.apiKey,
    model: model.model,
    temperature: 0,
    maxTokens: 24,
    system: "You are a connection test. Reply with the single word: ready.",
    messages: [{ role: "user", content: "Reply with: ready" }],
    timeoutMs: 15000,
  });

  if (result.ok) {
    return Response.json({ ok: true, message: `Connected to ${model.provider} (${model.model}).`, sample: result.text.slice(0, 80) });
  }

  const reasons: Record<string, string> = {
    auth: "The provider rejected that key. Check it was copied whole and has no extra spaces.",
    timeout: "The provider did not answer in 15 seconds. Try again, or use a smaller model.",
    network: "The endpoint could not be reached. Check the base URL, especially for a local model.",
    http: "The provider refused the request. Check the model name is available on that account.",
    parse: "The provider answered in a shape this client does not recognise. Check the base URL points at the API root.",
    empty: "The provider connected but returned no text. Check the model name.",
    refusal: "The provider refused the test prompt. Try a different model.",
    truncated: "The answer was cut off. Raise the token limit and try again.",
  };
  return Response.json({ ok: false, message: reasons[result.reason] ?? "That provider could not be reached." });
}
