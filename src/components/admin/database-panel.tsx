"use client";

import { useActionState, useState } from "react";
import { AlertTriangle, DatabaseBackup, Loader2, RotateCcw, Wifi } from "lucide-react";
import { backupNowAction, restoreLatestAction, testMongoAction } from "@/app/actions/database";
import type { FormState } from "@/app/actions/admin";

/**
 * Buttons for the MongoDB backup page.
 *
 * Restore is deliberately two-step: it replaces the live database file, so one stray click
 * should not be enough.
 */

const initial: FormState = {};

function Result({ state }: { state: FormState }) {
  if (state.error) {
    return (
      <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-[#f7e4e1] px-3 py-2 text-[12px] text-[#a33a26]">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        {state.error}
      </p>
    );
  }
  if (state.success) {
    return (
      <p role="status" className="mt-3 rounded-lg bg-moss-soft px-3 py-2 text-[12px] text-moss">
        {state.success}
      </p>
    );
  }
  return null;
}

export function DatabasePanel({ configured }: { configured: boolean }) {
  const [backupState, backup, backupPending] = useActionState(backupNowAction, initial);
  const [restoreState, restore, restorePending] = useActionState(restoreLatestAction, initial);
  const [testState, test, testPending] = useActionState(testMongoAction, initial);
  const [confirmRestore, setConfirmRestore] = useState(false);

  return (
    <div className="mt-4 rounded-xl border border-[#e6e4dd] bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => test(new FormData())}
          className="btn btn-sm border border-line-strong bg-white"
          disabled={!configured || testPending}
        >
          {testPending ? <Loader2 className="size-3.5 animate-spin" /> : <Wifi className="size-3.5" />}
          {testPending ? "Testing…" : "Test connection"}
        </button>

        <button
          type="button"
          onClick={() => backup(new FormData())}
          className="btn btn-dark btn-sm"
          disabled={!configured || backupPending}
        >
          {backupPending ? <Loader2 className="size-3.5 animate-spin" /> : <DatabaseBackup className="size-3.5" />}
          {backupPending ? "Backing up…" : "Back up now"}
        </button>

        {confirmRestore ? (
          <span className="inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmRestore(false);
                restore(new FormData());
              }}
              className="btn btn-sm bg-[#a33a26] text-white"
              disabled={restorePending}
            >
              {restorePending ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
              {restorePending ? "Restoring…" : "Yes, replace live data"}
            </button>
            <button type="button" onClick={() => setConfirmRestore(false)} className="btn btn-sm border border-line-strong bg-white">
              Cancel
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmRestore(true)}
            className="btn btn-sm border border-line-strong bg-white"
            disabled={!configured || restorePending}
          >
            <RotateCcw className="size-3.5" />
            Restore newest snapshot
          </button>
        )}
      </div>

      {!configured ? (
        <p className="mt-3 text-[12px] text-muted">Add MONGODB_URI to the environment, then redeploy before using these buttons.</p>
      ) : (
        <p className="mt-3 text-[12px] text-muted">
          Restoring replaces the live database with the newest snapshot and cannot be undone. Take a backup first if the current data matters.
        </p>
      )}

      <Result state={testState} />
      <Result state={backupState} />
      <Result state={restoreState} />
    </div>
  );
}
