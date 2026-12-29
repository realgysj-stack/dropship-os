"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { backupNow, restoreLatest } from "@/lib/mongo/sync";
import { describeMongoConfig, mongoConfig } from "@/lib/mongo/config";
import { pingMongo } from "@/lib/mongo/store";
import type { FormState } from "./admin";

/**
 * Server actions for the MongoDB backup page.
 *
 * Every action requires a signed-in admin. The connection string is never accepted from the
 * browser: it is read from MONGODB_URI so a stolen session cannot redirect backups to
 * another cluster.
 */

export async function backupNowAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  try {
    await requireUser();
    const result = await backupNow();
    revalidatePath("/admin/database");
    return result.ok ? { success: result.message } : { error: result.message };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Backup failed" };
  }
}

export async function restoreLatestAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  try {
    await requireUser();
    const result = await restoreLatest();
    revalidatePath("/admin/database");
    return result.ok ? { success: result.message } : { error: result.message };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Restore failed" };
  }
}

export async function testMongoAction(_prev: FormState, _formData: FormData): Promise<FormState> {
  try {
    await requireUser();
    const status = describeMongoConfig();
    if (!status.configured) return { error: status.problem };
    const config = mongoConfig();
    if (!config) return { error: "MongoDB settings could not be read" };
    const ping = await pingMongo(config);
    revalidatePath("/admin/database");
    return ping.ok ? { success: `${ping.message} (${ping.latencyMs} ms)` } : { error: ping.message };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not reach MongoDB" };
  }
}
