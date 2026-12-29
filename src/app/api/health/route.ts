import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    db().prepare("SELECT 1").get();
    return Response.json({ status: "ok", database: "ok", uptime: Math.round(process.uptime()) });
  } catch (error) {
    console.error("Health check failed", error);
    return Response.json({ status: "error", database: "unavailable" }, { status: 503 });
  }
}
