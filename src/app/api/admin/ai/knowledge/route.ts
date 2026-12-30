import { getSessionUser, getStaffUser } from "@/lib/auth";
import { ASSISTANT_ROLES, type AssistantRole } from "@/lib/ai/config";
import { addKnowledge, deleteKnowledge, listKnowledge } from "@/lib/ai/rag";

export const dynamic = "force-dynamic";

/** Reference material for retrieval. Staff only, for the same reason as the model settings. */
async function guard(): Promise<Response | null> {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to manage reference material." }, { status: 401 });
  // Authentication is not authorisation: only staff roles may read or change assistant settings.
  const staff = await getStaffUser();
  return staff ? null : Response.json({ error: "Staff access only." }, { status: 403 });
}

function isRole(value: unknown): value is AssistantRole {
  return typeof value === "string" && (ASSISTANT_ROLES as readonly string[]).includes(value);
}

export async function GET(request: Request): Promise<Response> {
  const denied = await guard();
  if (denied) return denied;
  const role = new URL(request.url).searchParams.get("role");
  return Response.json({ entries: listKnowledge(isRole(role) ? role : undefined) });
}

export async function POST(request: Request): Promise<Response> {
  const denied = await guard();
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }
  if (!body || typeof body !== "object") return Response.json({ error: "Send a JSON body." }, { status: 400 });

  try {
    const entry = addKnowledge(body as Record<string, unknown>);
    return Response.json({ entry }, { status: 201 });
  } catch (error) {
    // Only a short, human-written validation message is echoed; anything else could name
    // internals such as file paths or SQL.
    const raw = error instanceof Error ? error.message : "";
    const message = raw && raw.length <= 200 && !/[\n\/\\]/.test(raw) ? raw : "That entry could not be saved.";
    return Response.json({ error: message.slice(0, 200) }, { status: 400 });
  }
}

export async function DELETE(request: Request): Promise<Response> {
  const denied = await guard();
  if (denied) return denied;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!deleteKnowledge(id)) return Response.json({ error: "That entry no longer exists." }, { status: 404 });
  return Response.json({ ok: true });
}
