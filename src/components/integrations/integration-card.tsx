"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Loader2,
  Plug,
  RefreshCw,
  Trash2,
  XCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { clearIntegrationAction, saveIntegrationAction, testIntegrationAction } from "@/app/actions/integrations";
import type { FormState } from "@/app/actions/admin";
import type { IntegrationDefinition, IntegrationTestResult, IntegrationView } from "@/lib/integrations/types";

function StatusBadge({ status, fromEnv }: { status: IntegrationView["status"]; fromEnv: boolean }) {
  if (status === "connected") {
    return (
      <span className="pill bg-moss-soft text-moss">
        <CheckCircle2 className="mr-1 size-3" /> Connected
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="pill bg-[#f7e4e1] text-[#a33a26]">
        <XCircle className="mr-1 size-3" /> Check failed
      </span>
    );
  }
  return (
    <span className="pill bg-paper-2 text-muted">
      <Plug className="mr-1 size-3" /> {fromEnv ? "From environment" : "Not verified"}
    </span>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-dark btn-sm" disabled={pending}>
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
      {pending ? "Saving…" : "Save"}
    </button>
  );
}

export function IntegrationCard({
  definition,
  view,
}: {
  definition: IntegrationDefinition;
  view: IntegrationView;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(saveIntegrationAction, {});
  const [open, setOpen] = useState(false);
  const [test, setTest] = useState<IntegrationTestResult | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [pendingTest, startTest] = useTransition();
  const [pendingRemove, startRemove] = useTransition();
  const [removeError, setRemoveError] = useState<string | null>(null);
  const router = useRouter();
  const errors = state.fieldErrors ?? {};

  const configured = definition.fields.every((field) =>
    field.type === "secret" ? view.secrets[field.key]?.stored || !field.required : view.values[field.key]?.trim(),
  );

  const runTest = () => {
    startTest(async () => {
      const result = await testIntegrationAction(definition.id);
      setTest(result);
      router.refresh();
    });
  };

  const remove = () => {
    if (!confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    startTest(() => {});
    startRemove(async () => {
      const result = await clearIntegrationAction(definition.id);
      if (result.ok) {
        setConfirmRemove(false);
        setTest(null);
        router.refresh();
      } else {
        setRemoveError(result.error ?? "Could not remove.");
      }
    });
  };

  return (
    <section id={definition.id} className="admin-card scroll-mt-24 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[13.5px] font-medium leading-snug">{definition.name}</h3>
            <StatusBadge status={view.status} fromEnv={view.fromEnv} />
            {definition.essential ? (
              <span className="pill bg-ember-soft text-ember">Launch critical</span>
            ) : null}
          </div>
          <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-muted">{definition.tagline}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
            {definition.cost ? <span>{definition.cost}</span> : null}
            <a
              href={definition.docsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              Vendor docs <ExternalLink className="size-3" />
            </a>
            <span>{definition.fields.length} {definition.fields.length === 1 ? "field" : "fields"}</span>
            {view.updatedAt ? <span>Saved {view.updatedAt.slice(0, 10)}</span> : null}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          aria-expanded={open}
          aria-controls={`panel-${definition.id}`}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide" : configured ? "Edit" : "Add keys"}
          <ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>

      {!open && view.lastError ? (
        <p className="mx-5 mb-4 flex items-start gap-2 rounded-lg bg-[#f7e4e1] px-3 py-2 text-[11.5px] leading-relaxed text-[#a33a26]">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {view.lastError}
        </p>
      ) : null}

      {open ? (
        <div id={`panel-${definition.id}`} className="border-t border-[#e6e4dd] bg-paper-2/40 p-5">
          {view.fromEnv ? (
            <p className="mb-4 rounded-lg border border-line bg-white px-3 py-2 text-[11.5px] leading-relaxed text-muted">
              These values are set by environment variables on the server, which win over anything saved here. Change them in your
              hosting dashboard to keep the connection across redeploys.
            </p>
          ) : null}

          <form action={formAction} className="space-y-3.5">
            <input type="hidden" name="__id" value={definition.id} />
            {definition.fields.map((field) => {
              const hint = view.secrets[field.key]?.hint;
              const stored = view.secrets[field.key]?.stored ?? false;
              const error = errors[field.key];
              const describedBy = `help-${definition.id}-${field.key}`;
              return (
                <div key={field.key}>
                  <label htmlFor={`${definition.id}-${field.key}`} className="label">
                    {field.label}
                    {field.required ? <span className="ml-1 text-ember">*</span> : null}
                    {field.type === "secret" && stored ? (
                      <span className="ml-2 text-[10.5px] font-normal text-muted">saved {hint}</span>
                    ) : null}
                  </label>

                  {field.type === "select" ? (
                    <select
                      id={`${definition.id}-${field.key}`}
                      name={`f_${field.key}`}
                      defaultValue={view.values[field.key] || field.options?.[0]?.value || ""}
                      className={`field ${error ? "border-ember" : ""}`}
                      aria-describedby={field.help ? describedBy : undefined}
                    >
                      {(field.options ?? []).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : field.type === "textarea" ? (
                    <textarea
                      id={`${definition.id}-${field.key}`}
                      name={`f_${field.key}`}
                      defaultValue={view.values[field.key]}
                      placeholder={field.placeholder}
                      rows={3}
                      className={`field ${error ? "border-ember" : ""}`}
                      aria-describedby={field.help ? describedBy : undefined}
                    />
                  ) : (
                    <input
                      id={`${definition.id}-${field.key}`}
                      name={`f_${field.key}`}
                      type={field.type === "secret" ? "password" : field.type === "email" ? "email" : "text"}
                      inputMode={field.type === "url" ? "url" : undefined}
                      autoComplete={field.type === "secret" ? "new-password" : "off"}
                      defaultValue=""
                      placeholder={stored ? "Leave blank to keep the saved value" : field.placeholder}
                      className={`field ${error ? "border-ember" : ""}`}
                      aria-describedby={field.help ? describedBy : undefined}
                      aria-invalid={error ? true : undefined}
                    />
                  )}

                  {field.help ? (
                    <p id={describedBy} className="mt-1 text-[11px] leading-relaxed text-muted">
                      {field.help}
                    </p>
                  ) : null}
                  {error ? <p className="mt-1 text-[11.5px] text-ember">{error}</p> : null}
                  {field.type === "secret" && stored ? (
                    <label className="mt-1.5 flex items-center gap-2 text-[11px] text-muted">
                      <input type="checkbox" name={`clear_${field.key}`} className="size-3.5 accent-[#c9482b]" />
                      Remove the saved value
                    </label>
                  ) : null}
                </div>
              );
            })}

            {state.error ? (
              <p className="rounded-lg bg-[#f7e4e1] px-3 py-2 text-[12px] text-[#a33a26]" role="alert">
                {state.error}
              </p>
            ) : null}
            {state.success ? (
              <p className="rounded-lg bg-moss-soft px-3 py-2 text-[12px] text-moss" role="status">
                {state.success}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <SaveButton />
              <button type="button" className="btn btn-outline btn-sm" onClick={runTest} disabled={pendingTest}>
                {pendingTest ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                {pendingTest ? "Testing…" : "Test connection"}
              </button>
              {view.updatedAt || view.fromEnv ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm text-ember"
                  onClick={remove}
                  disabled={pendingRemove}
                >
                  <Trash2 className="size-3.5" />
                  {confirmRemove ? "Confirm remove" : "Remove"}
                </button>
              ) : null}
            </div>

            {removeError ? <p className="text-[11.5px] text-ember">{removeError}</p> : null}
          </form>

          {test ? (
            <p
              role="status"
              className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[11.5px] leading-relaxed ${
                test.ok ? "bg-moss-soft text-moss" : "bg-[#f7e4e1] text-[#a33a26]"
              }`}
            >
              {test.ok ? (
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              )}
              {test.message}
            </p>
          ) : null}

          {view.lastCheckedAt && !test ? (
            <p className="mt-3 text-[11px] text-muted">
              Last checked {view.lastCheckedAt.replace("T", " ").slice(0, 16)} UTC
              {view.lastError ? ` — ${view.lastError}` : ""}
            </p>
          ) : null}

          {definition.gotchas && definition.gotchas.length > 0 ? (
            <details className="mt-4 rounded-lg border border-line bg-white px-3 py-2">
              <summary className="cursor-pointer text-[11.5px] font-medium">Before you connect</summary>
              <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-muted">
                {definition.gotchas.map((gotcha) => (
                  <li key={gotcha}>• {gotcha}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
