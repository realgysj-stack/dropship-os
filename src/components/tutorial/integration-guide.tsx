"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, ExternalLink, Lock, Search } from "lucide-react";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  type IntegrationCategory,
  type IntegrationDefinition,
  type IntegrationTest,
} from "@/lib/integrations/types";

function testSummary(test: IntegrationTest): string {
  switch (test.kind) {
    case "none":
      return "No automated check for this one. Verify it by hand once, then trust the saved values.";
    case "url":
      return "Fetches the address you saved, so a typo or a moved page shows up straight away.";
    case "bearer":
      return "Sends one read-only request with the key you saved to confirm the account answers.";
    case "basic":
      return "Signs in once with the saved username and password to confirm the account answers.";
    case "json-post":
      return "Sends one small request built from the saved fields and checks the reply.";
    case "stripe":
      return "Asks the provider for your account balance with the saved key. No charge is created.";
    default:
      return "Sends one read-only request with the saved credentials to confirm the account answers.";
  }
}

function matches(item: IntegrationDefinition, query: string, category: IntegrationCategory | "all"): boolean {
  if (category !== "all" && item.category !== category) return false;
  if (!query) return true;
  const haystack = [
    item.name,
    item.tagline,
    item.cost ?? "",
    CATEGORY_LABELS[item.category],
    ...item.fields.map((field) => `${field.label} ${field.help ?? ""}`),
    ...item.setupSteps,
    ...(item.gotchas ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function IntegrationEntry({ item }: { item: IntegrationDefinition }) {
  const [open, setOpen] = useState(false);
  const panelId = `guide-panel-${item.id}`;
  const buttonId = `guide-trigger-${item.id}`;

  return (
    <li className="border-b border-[#efede7] last:border-b-0">
      <h4>
        <button
          type="button"
          id={buttonId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-[#fbfaf7] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:px-5"
        >
          <span
            className={`mt-1 size-1.5 shrink-0 rounded-full ${open ? "bg-ember" : "bg-line-strong"}`}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-[13.5px] font-medium">{item.name}</span>
              {item.essential ? (
                <span className="pill bg-moss-soft text-moss">Launch critical</span>
              ) : null}
              {item.cost ? <span className="text-[11px] text-muted">{item.cost}</span> : null}
            </span>
            <span className="mt-0.5 block text-[12.5px] leading-relaxed text-muted">{item.tagline}</span>
          </span>
          <span className="mt-0.5 shrink-0 text-[11px] text-muted" aria-hidden>
            {item.fields.length} field{item.fields.length === 1 ? "" : "s"}
          </span>
        </button>
      </h4>

      <div id={panelId} role="region" aria-labelledby={buttonId} hidden={!open} className="px-4 pb-5 sm:px-5">
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <p className="text-[10.5px] uppercase tracking-[0.12em] text-muted">Setup, in order</p>
            <ol className="mt-2 space-y-1.5">
              {item.setupSteps.map((step, index) => (
                <li key={step} className="flex gap-2 text-[12.5px] leading-relaxed">
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-paper-2 text-[9.5px] font-semibold tabular text-muted">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div>
            <p className="text-[10.5px] uppercase tracking-[0.12em] text-muted">What it asks for</p>
            <ul className="mt-2 space-y-1.5">
              {item.fields.map((field) => (
                <li key={field.key} className="rounded-lg border border-[#efede7] bg-[#fbfaf7] px-2.5 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12px] font-medium">{field.label}</span>
                    {field.type === "secret" ? (
                      <span className="pill bg-ember-soft text-[#8a3a26]">
                        <Lock className="size-2.5" aria-hidden />
                        Secret
                      </span>
                    ) : null}
                    {field.required ? <span className="pill bg-paper-2 text-muted">Required</span> : null}
                  </div>
                  {field.help ? (
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{field.help}</p>
                  ) : null}
                  {field.prefix ? (
                    <p className="mt-0.5 text-[11px] text-muted">
                      Starts with <code className="rounded bg-white px-1 py-0.5 text-[10.5px]">{field.prefix}</code>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {item.gotchas && item.gotchas.length > 0 ? (
          <div className="mt-4 rounded-lg border border-[#e8d9b8] bg-[#fbf0dc] px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[#8a5a12]">
              <AlertTriangle className="size-3.5" aria-hidden />
              Where this goes wrong
            </p>
            <ul className="mt-1.5 space-y-1 text-[12px] leading-relaxed text-[#8a5a12]">
              {item.gotchas.map((gotcha) => (
                <li key={gotcha}>{gotcha}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-3 rounded-lg bg-paper-2/60 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-muted">
            <CheckCircle2 className="size-3.5" aria-hidden />
            How the test works
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">{testSummary(item.test)}</p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <a
            href={item.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12px] text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
          >
            Vendor documentation
            <ExternalLink className="size-3" aria-hidden />
          </a>
          {item.signupUrl ? (
            <a
              href={item.signupUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[12px] text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              Create an account
              <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : null}
          <a
            href={`/admin/integrations#${item.id}`}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink"
          >
            Connect it now
            <ArrowRight className="size-3" aria-hidden />
          </a>
        </div>
      </div>
    </li>
  );
}

export function IntegrationGuide({ items }: { items: IntegrationDefinition[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<IntegrationCategory | "all">("all");
  const normalized = query.trim().toLowerCase();

  const visible = useMemo(
    () => items.filter((item) => matches(item, normalized, category)),
    [items, normalized, category],
  );

  const categories = useMemo(
    () => CATEGORY_ORDER.filter((key) => items.some((item) => item.category === key)),
    [items],
  );

  const groups = useMemo(
    () =>
      categories
        .map((key) => ({ key, entries: visible.filter((item) => item.category === key) }))
        .filter((group) => group.entries.length > 0),
    [categories, visible],
  );

  if (items.length === 0) {
    return (
      <div className="admin-card mt-4 border-dashed p-5">
        <p className="text-[13px] font-medium">No integrations are registered yet</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
          The integration registry is empty, so there is nothing to walk through here yet. Cards appear as soon as
          services are registered.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4">
      <div className="admin-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="w-full max-w-sm">
            <label htmlFor="guide-search" className="label">
              Search integrations
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <input
                id="guide-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Stripe, supplier, email, API key…"
                className="field bg-white pl-9 text-[13px]"
              />
            </div>
          </div>
          <p aria-live="polite" className="text-[12px] tabular text-muted">
            {visible.length} of {items.length} integration{items.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
          <button
            type="button"
            onClick={() => setCategory("all")}
            aria-pressed={category === "all"}
            className={`rounded-full border px-3 py-1 text-[11.5px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
              category === "all"
                ? "border-ink bg-ink text-white"
                : "border-[#e6e4dd] bg-white text-muted hover:border-ink/40 hover:text-ink"
            }`}
          >
            All
          </button>
          {categories.map((key) => {
            const active = category === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                aria-pressed={active}
                className={`rounded-full border px-3 py-1 text-[11.5px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                  active
                    ? "border-ink bg-ink text-white"
                    : "border-[#e6e4dd] bg-white text-muted hover:border-ink/40 hover:text-ink"
                }`}
              >
                {CATEGORY_LABELS[key]}
              </button>
            );
          })}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="admin-card mt-3 p-5">
          <p className="text-[13px] font-medium">Nothing matches that search</p>
          <p className="mt-1 text-[12.5px] text-muted">
            Try a provider name, a field like &ldquo;API key&rdquo;, or clear the category filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setCategory("all");
            }}
            className="btn btn-outline btn-sm mt-3"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {groups.map((group) => (
            <section key={group.key} aria-labelledby={`guide-cat-${group.key}`} className="admin-card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-[#efede7] px-4 py-3 sm:px-5">
                <h3 id={`guide-cat-${group.key}`} className="text-[13px] font-medium">
                  {CATEGORY_LABELS[group.key]}
                </h3>
                <span className="pill bg-paper-2 text-muted">{group.entries.length}</span>
              </div>
              <ul>
                {group.entries.map((item) => (
                  <IntegrationEntry key={item.id} item={item} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
