"use client";

import { useOptimistic, useState, useTransition } from "react";
import { AlertCircle, CheckCircle2, Circle, Clock } from "lucide-react";
import { toggleSetupStepAction } from "@/app/actions/setup";
import type { SetupStep } from "@/lib/setup-types";

type Toggle = { id: string; done: boolean };

function applyToggle(state: string[], change: Toggle): string[] {
  if (change.done) return state.includes(change.id) ? state : [...state, change.id];
  return state.filter((id) => id !== change.id);
}

export function SetupChecklist({ steps, completed }: { steps: SetupStep[]; completed: string[] }) {
  const [optimistic, toggleOptimistic] = useOptimistic(completed, applyToggle);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (steps.length === 0) return null;

  const done = new Set(optimistic);
  const doneCount = steps.filter((step) => done.has(step.id)).length;

  const phases: { phase: string; items: SetupStep[] }[] = [];
  for (const step of steps) {
    const last = phases[phases.length - 1];
    if (last && last.phase === step.phase) last.items.push(step);
    else phases.push({ phase: step.phase, items: [step] });
  }

  function toggle(step: SetupStep, next: boolean) {
    setError(null);
    startTransition(async () => {
      toggleOptimistic({ id: step.id, done: next });
      const result = await toggleSetupStepAction({ stepId: step.id, done: next });
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <section aria-labelledby="setup-checklist-heading" className="mt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="setup-checklist-heading" className="text-lg font-medium tracking-tight">
            Launch checklist
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            Work top to bottom. Every step has a check you can verify before ticking it.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[12px] tabular text-muted">
            {doneCount}/{steps.length} done
          </span>
          <div
            className="h-1.5 w-28 overflow-hidden rounded-full bg-paper-2"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={doneCount}
            aria-label="Checklist progress"
          >
            <div
              className="h-full rounded-full bg-moss transition-[width] duration-300"
              style={{ width: `${steps.length ? (doneCount / steps.length) * 100 : 0}%` }}
            />
          </div>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-lg border border-[#e8c9c1] bg-[#fbf0dc] px-4 py-3 text-[12.5px] text-[#8a3a26]"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{error}</p>
        </div>
      ) : null}

      <div className="mt-4 space-y-4">
        {phases.map((group) => (
          <div key={group.phase} className="admin-card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-[#efede7] px-5 py-3.5">
              <h3 className="text-[13px] font-medium">{group.phase}</h3>
              <span className="pill bg-paper-2 text-muted">
                {group.items.filter((step) => done.has(step.id)).length}/{group.items.length}
              </span>
            </div>
            <ul className="divide-y divide-[#efede7]">
              {group.items.map((step) => {
                const isDone = done.has(step.id);
                return (
                  <li key={step.id} className="flex gap-3 px-4 py-4 sm:px-5">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isDone}
                      aria-label={`Mark "${step.title}" as ${isDone ? "not done" : "done"}`}
                      disabled={isPending}
                      onClick={() => toggle(step, !isDone)}
                      className="mt-0.5 shrink-0 rounded-full text-muted transition hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:opacity-60"
                    >
                      {isDone ? (
                        <CheckCircle2 className="size-5 text-moss" aria-hidden />
                      ) : (
                        <Circle className="size-5" aria-hidden />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <p className={`text-[13.5px] font-medium ${isDone ? "text-muted line-through" : ""}`}>
                          {step.title}
                        </p>
                        <span className="flex items-center gap-1 text-[11px] text-muted">
                          <Clock className="size-3" aria-hidden />
                          {step.time}
                          {step.cost ? <span aria-hidden>·</span> : null}
                          {step.cost ? <span>{step.cost}</span> : null}
                        </span>
                      </div>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{step.detail}</p>
                      <p className="mt-1.5 text-[12px] leading-relaxed">
                        <span className="font-medium text-moss">Done when:</span>{" "}
                        <span className="text-muted">{step.doneWhen}</span>
                      </p>
                      {step.gotcha ? (
                        <p className="mt-1.5 rounded-lg bg-[#fbf0dc] px-2.5 py-1.5 text-[11.5px] leading-relaxed text-[#8a5a12]">
                          Watch out: {step.gotcha}
                        </p>
                      ) : null}
                      {step.links && step.links.length > 0 ? (
                        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                          {step.links.map((link) => (
                            <li key={link.url}>
                              <a
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11.5px] text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                              >
                                {link.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
