import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../lib/api";
import { Skeleton } from "../ui";

/** A clipboard button that reports success in place, without moving the layout. */
export function CopyButton({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    if (timer.current !== null) window.clearTimeout(timer.current);
    try {
      if (!value) throw new Error("Nothing to copy");
      await navigator.clipboard.writeText(value);
      setState("copied");
      timer.current = window.setTimeout(() => {
        setState("idle");
        timer.current = null;
      }, 2200);
    } catch {
      setState("failed");
    }
  }

  return (
    <span className="wiz-copy">
      <button type="button" className="btn btn-quiet btn-sm" onClick={() => void copy()} disabled={!value}>
        {state === "copied" ? "Copied" : state === "failed" ? "Select it above" : label}
      </button>
      <span className="wiz-copy-status" role="status" aria-live="polite">
        {state === "copied" ? "Copied to the clipboard." : ""}
      </span>
    </span>
  );
}

/** One labelled control with optional hint and inline error, wired to the same ids. */
export function FieldShell({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className={`field${error ? " has-error" : ""}`}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint ? <p className="field-hint">{hint}</p> : null}
      {error ? (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * A fixed-height status line for a form. It always occupies its line so a save never nudges
 * the buttons below it, and it announces politely rather than stealing focus.
 */
export function SaveStatus({ state, message }: { state: SaveState; message: string }) {
  const tone = state === "error" ? " is-error" : state === "saved" ? " is-saved" : "";
  return (
    <p className={`set-status${tone}`} role="status" aria-live="polite">
      {message}
    </p>
  );
}

/** The server's message when it sent one, otherwise a safe fallback. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError && error.message ? error.message : fallback;
}

/** Field errors from a 400, keyed by the API's own field names. */
export function fieldErrorsOf(error: unknown): Record<string, string> {
  return error instanceof ApiError && error.fieldErrors ? error.fieldErrors : {};
}

/** True when the API rejected the request because the merchant token is no longer valid. */
export function isUnauthorised(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/** Placeholder for a card whose data is still arriving. */
export function SettingsSkeleton({ rows = 3, label = "Loading settings" }: { rows?: number; label?: string }) {
  return (
    <div className="set-card set-skeleton" aria-hidden="true">
      <Skeleton className="skeleton-line" style={{ width: "38%", height: 18 }} />
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="skeleton-line" style={{ width: `${72 - index * 9}%` }} />
      ))}
      <span className="sr-only" role="status">
        {label}
      </span>
    </div>
  );
}
