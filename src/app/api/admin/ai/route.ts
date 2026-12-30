import { getSessionUser, getStaffUser } from "@/lib/auth";
import { ASSISTANT_ROLES, getPublicAiConfig, updateAssistantConfig, type AssistantRole } from "@/lib/ai/config";
import { PROVIDERS } from "@/lib/ai/catalog";

export const dynamic = "force-dynamic";

/**
 * Model configuration for the two assistants. Staff only: the session cookie is checked here rather
 * than in middleware so the check sits beside the write.
 */
async function guard(): Promise<Response | null> {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to manage assistant models." }, { status: 401 });
  // Authentication is not authorisation: only staff roles may read or change assistant settings.
  const staff = await getStaffUser();
  return staff ? null : Response.json({ error: "Staff access only." }, { status: 403 });
}

function isRole(value: unknown): value is AssistantRole {
  return typeof value === "string" && (ASSISTANT_ROLES as readonly string[]).includes(value);
}

export async function GET(): Promise<Response> {
  const denied = await guard();
  if (denied) return denied;
  return Response.json({
    config: getPublicAiConfig(),
    providers: PROVIDERS.map((provider) => ({
      id: provider.id,
      name: provider.name,
      protocol: provider.protocol,
      baseUrl: provider.baseUrl,
      envKey: provider.envKey,
      keyOptional: provider.keyOptional === true,
      docs: provider.docs,
      models: provider.models,
    })),
  });
}

export async function PUT(request: Request): Promise<Response> {
  const denied = await guard();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }
  if (!body || typeof body !== "object") return Response.json({ error: "Send a JSON body." }, { status: 400 });
  const { role, config } = body as { role?: unknown; config?: unknown };
  if (!isRole(role)) return Response.json({ error: "Choose the shop or the builder assistant." }, { status: 400 });
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return Response.json({ error: "Send the settings to save." }, { status: 400 });
  }

  try {
    updateAssistantConfig(role, config as Record<string, unknown>);
  } catch (error) {
    // Only a short, human-written validation message is echoed; anything else could name
    // internals such as file paths or SQL.
    const raw = error instanceof Error ? error.message : "";
    const message = raw && raw.length <= 200 && !/[\n\/\\]/.test(raw) ? raw : "That configuration could not be saved.";
    return Response.json({ error: message.slice(0, 200) }, { status: 400 });
  }
  return Response.json({ config: getPublicAiConfig() });
}
