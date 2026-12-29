"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getDefinition } from "@/lib/integrations/registry";
import {
  clearIntegration,
  getIntegrationRecord,
  recordCheck,
  resolveCredentials,
  saveIntegration,
} from "@/lib/integrations/store";
import { verifyIntegration } from "@/lib/integrations/verify";
import type { IntegrationTestResult } from "@/lib/integrations/types";
import type { FormState } from "./admin";

/**
 * Server actions for the integrations manager.
 *
 * The client never sends a definition — only an id and field values — so a malicious form
 * cannot invent credential fields, and every write is re-validated against the registry.
 */

function isValidUrl(value: string): boolean {
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    return url.hostname.includes(".") && !url.hostname.startsWith(".");
  } catch {
    return false;
  }
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function saveIntegrationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    await requireUser();
    const id = String(formData.get("__id") ?? "").trim();
    const def = getDefinition(id);
    if (!def) return { error: "That integration is not recognised. Refresh the page and try again." };

    const values: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    const clearSecrets: string[] = [];
    const fieldErrors: Record<string, string> = {};

    for (const field of def.fields) {
      const raw = formData.get(`f_${field.key}`);
      const text = typeof raw === "string" ? raw.trim() : "";

      if (field.type === "secret") {
        const clear = formData.get(`clear_${field.key}`) === "on";
        if (clear) clearSecrets.push(field.key);
        else if (text) secrets[field.key] = text;
        continue;
      }

      if (field.type === "url" && text && !isValidUrl(text)) {
        fieldErrors[field.key] = "Enter a full URL, or a domain like example.com.";
        continue;
      }
      if (field.type === "email" && text && !isValidEmail(text)) {
        fieldErrors[field.key] = "Enter a valid email address.";
        continue;
      }
      if (field.type === "select" && text && field.options && !field.options.some((option) => option.value === text)) {
        fieldErrors[field.key] = "Choose one of the listed options.";
        continue;
      }
      values[field.key] = text;
    }

    if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

    saveIntegration(def.id, { values, secrets, clearSecrets });
    revalidatePath("/admin/integrations");
    revalidatePath("/admin/setup");
    return { success: `${def.name} saved. Run a connection test to confirm it works.` };
  } catch (error) {
    console.error("Could not save integration", error);
    return { error: "The integration could not be saved. Check the server logs and try again." };
  }
}

export async function testIntegrationAction(id: string): Promise<IntegrationTestResult> {
  const checkedAt = new Date().toISOString();
  try {
    await requireUser();
    const def = getDefinition(typeof id === "string" ? id : "");
    if (!def) return { ok: false, message: "That integration is not recognised.", checkedAt };

    const record = getIntegrationRecord(def.id);
    const { values, missing } = resolveCredentials(def, record);
    const result = await verifyIntegration(def, values, missing);

    // Only persist a verdict for a check that actually ran against the vendor.
    if (result.message !== "This integration has no automatic check. Save it, then follow the tutorial's manual test steps.") {
      recordCheck(def.id, { ok: result.ok, message: result.message });
    }

    revalidatePath("/admin/integrations");
    revalidatePath("/admin/setup");
    return result;
  } catch (error) {
    console.error("Integration test failed", error);
    return { ok: false, message: "The test could not run. Try again in a moment.", checkedAt };
  }
}

export async function clearIntegrationAction(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireUser();
    const def = getDefinition(typeof id === "string" ? id : "");
    if (!def) return { ok: false, error: "That integration is not recognised." };
    clearIntegration(def.id);
    revalidatePath("/admin/integrations");
    revalidatePath("/admin/setup");
    return { ok: true };
  } catch (error) {
    console.error("Could not remove integration", error);
    return { ok: false, error: "The integration could not be removed. Try again in a moment." };
  }
}
