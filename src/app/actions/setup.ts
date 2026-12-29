"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { setSetupStepCompleted } from "@/lib/queries";
import { STEPS } from "@/lib/setup";

export type ToggleStepResult =
  | { ok: true; completed: string[] }
  | { ok: false; error: string };

/**
 * Marks a launch checklist step done or not done.
 * Rejects unknown ids so a stale page cannot write orphan progress, and returns
 * the error to the client instead of swallowing it — the checklist shows it.
 */
export async function toggleSetupStepAction(input: {
  stepId: string;
  done: boolean;
}): Promise<ToggleStepResult> {
  try {
    await requireUser();
    const stepId = typeof input?.stepId === "string" ? input.stepId : "";
    const step = STEPS.find((s) => s.id === stepId);
    if (!step) {
      return { ok: false, error: "That checklist step no longer exists. Refresh the page and try again." };
    }
    if (typeof input.done !== "boolean") {
      return { ok: false, error: "Could not tell whether to check or uncheck this step." };
    }

    const completed = setSetupStepCompleted(step.id, input.done);
    revalidatePath("/admin/setup");
    return { ok: true, completed };
  } catch (error) {
    console.error("Could not update setup progress", error);
    return { ok: false, error: "Progress could not be saved. Try again in a moment." };
  }
}
