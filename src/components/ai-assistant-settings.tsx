"use client";

import { useMemo, useState } from "react";
import { Bot, Check, KeyRound, Loader2, Plus, Save, Sparkles, Trash2, Zap } from "lucide-react";

/**
 * Admin screen for choosing how each assistant answers: a local agent with no vendor involved, or
 * a model API. Keys are write-only here — the server returns only the last four characters — and
 * every save is validated and encrypted before it is stored.
 */

export type PublicAssistant = {
  mode: "local" | "api";
  provider: string;
  model: string;
  baseUrl: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  rules: string;
  ragEnabled: boolean;
  ragTopK: number;
  keyHint: string;
  hasKey: boolean;
  updatedAt: string | null;
};

export type ProviderView = {
  id: string;
  name: string;
  protocol: string;
  baseUrl: string;
  envKey: string | null;
  keyOptional: boolean;
  docs: string;
  models: { id: string; label: string; note: string }[];
};

export type KnowledgeView = {
  id: number;
  role: string;
  title: string;
  body: string;
  tags: string;
  updatedAt: string;
};

type Role = "shop" | "builder";

const ROLE_COPY: Record<Role, { title: string; blurb: string }> = {
  shop: {
    title: "Shop assistant",
    blurb: "Answers shoppers on the storefront. Facts always come from the store database.",
  },
  builder: {
    title: "Shop builder assistant",
    blurb: "Helps a merchant open and configure their shop. It never quotes a licence figure.",
  },
};

const MODE_COPY = {
  local: {
    label: "Local agent",
    detail: "No vendor, no key, no cost. Answers come from the rules and facts already in this app.",
  },
  api: {
    label: "Model API",
    detail: "Send the prompt to a provider you choose. Answers are still checked before they are shown.",
  },
} as const;

function Banner({ tone, children }: { tone: "ok" | "bad"; children: React.ReactNode }) {
  return (
    <p
      className={`rounded-lg border px-3 py-2 text-[12px] ${
        tone === "ok" ? "border-[#cfe4d4] bg-[#f1f8f2] text-[#276239]" : "border-[#f0d3c8] bg-[#fdf4f0] text-[#8c3a1d]"
      }`}
    >
      {children}
    </p>
  );
}

function AssistantPanel({
  role,
  initial,
  providers,
}: {
  role: Role;
  initial: PublicAssistant;
  providers: ProviderView[];
}) {
  const [form, setForm] = useState<PublicAssistant>(initial);
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [customModel, setCustomModel] = useState(
    !providers.some((provider) => provider.models.some((model) => model.id === initial.model)),
  );

  const provider = providers.find((entry) => entry.id === form.provider) ?? providers[0];
  const models = useMemo(() => provider?.models ?? [], [provider]);

  function update<K extends keyof PublicAssistant>(key: K, value: PublicAssistant[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseProvider(id: string) {
    const next = providers.find((entry) => entry.id === id);
    const firstModel = next?.models[0]?.id ?? "";
    setCustomModel(next?.id === "custom" || firstModel === "");
    setForm((current) => ({
      ...current,
      provider: id,
      model: firstModel,
      baseUrl: next?.baseUrl ?? "",
    }));
  }

  async function save() {
    setBusy("save");
    setNotice(null);
    try {
      const response = await fetch("/api/admin/ai", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          role,
          config: {
            ...form,
            apiKey: apiKey.trim() ? apiKey : undefined,
            clearKey: clearKey || undefined,
          },
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        config?: Record<Role, PublicAssistant>;
      };
      if (!response.ok) {
        setNotice({ tone: "bad", text: payload.error ?? "That could not be saved." });
        return;
      }
      if (payload.config) setForm(payload.config[role]);
      setApiKey("");
      setClearKey(false);
      setNotice({ tone: "ok", text: "Saved. New answers use this configuration immediately." });
    } catch {
      setNotice({ tone: "bad", text: "The request did not reach the server. Try again." });
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    setNotice(null);
    try {
      const response = await fetch("/api/admin/ai/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const payload = (await response.json()) as { ok?: boolean; message?: string; error?: string };
      setNotice({
        tone: payload.ok ? "ok" : "bad",
        text: payload.message ?? payload.error ?? "No answer from the test.",
      });
    } catch {
      setNotice({ tone: "bad", text: "The test request did not reach the server." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="admin-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-[13px] font-medium">
            {role === "shop" ? <Sparkles className="size-4" /> : <Bot className="size-4" />}
            {ROLE_COPY[role].title}
          </p>
          <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-muted">{ROLE_COPY[role].blurb}</p>
        </div>
        <span className="rounded-full border border-line px-2.5 py-1 text-[11px] text-muted">
          {form.mode === "api" ? `API · ${provider?.name ?? form.provider}` : "Local agent"}
        </span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {(["local", "api"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => update("mode", mode)}
            className={`rounded-xl border p-3 text-left transition ${
              form.mode === mode ? "border-ink bg-paper-2" : "border-[#e6e4dd] bg-white hover:border-line-strong"
            }`}
          >
            <span className="flex items-center gap-2 text-[12.5px] font-medium">
              {mode === "local" ? <Zap className="size-3.5" /> : <KeyRound className="size-3.5" />}
              {MODE_COPY[mode].label}
              {form.mode === mode ? <Check className="ml-auto size-3.5" /> : null}
            </span>
            <span className="mt-1 block text-[11.5px] leading-relaxed text-muted">{MODE_COPY[mode].detail}</span>
          </button>
        ))}
      </div>

      {form.mode === "api" ? (
        <div className="mt-4 space-y-4 rounded-xl border border-[#e6e4dd] bg-paper-2/50 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor={`${role}-provider`}>
                Provider
              </label>
              <select
                id={`${role}-provider`}
                className="field"
                value={form.provider}
                onChange={(event) => chooseProvider(event.target.value)}
              >
                {providers.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor={`${role}-model`}>
                Model
              </label>
              {customModel ? (
                <input
                  id={`${role}-model`}
                  className="field"
                  value={form.model}
                  onChange={(event) => update("model", event.target.value)}
                  placeholder="Model id the endpoint expects"
                />
              ) : (
                <select
                  id={`${role}-model`}
                  className="field"
                  value={form.model}
                  onChange={(event) => {
                    if (event.target.value === "__custom") {
                      setCustomModel(true);
                      update("model", "");
                    } else {
                      update("model", event.target.value);
                    }
                  }}
                >
                  {models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.label}
                    </option>
                  ))}
                  <option value="__custom">Other model id…</option>
                </select>
              )}
              <p className="mt-1 text-[11px] text-muted">
                {models.find((model) => model.id === form.model)?.note ?? "Use the exact id from the provider."}
              </p>
            </div>
          </div>

          <div>
            <label className="label" htmlFor={`${role}-base`}>
              API base URL
            </label>
            <input
              id={`${role}-base`}
              className="field font-mono text-[12px]"
              value={form.baseUrl}
              onChange={(event) => update("baseUrl", event.target.value)}
              placeholder={provider?.baseUrl || "https://your-endpoint/v1"}
            />
            <p className="mt-1 text-[11px] text-muted">
              {provider?.protocol === "anthropic"
                ? "Anthropic format: requests go to /messages with the version header."
                : provider?.protocol === "google"
                  ? "Gemini format: requests go to /models/{model}:generateContent."
                  : "OpenAI-compatible: requests go to /chat/completions."}
            </p>
          </div>

          <div>
            <label className="label" htmlFor={`${role}-key`}>
              API key
            </label>
            <input
              id={`${role}-key`}
              className="field font-mono text-[12px]"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                setClearKey(false);
              }}
              placeholder={
                form.hasKey
                  ? `Saved key ending ${form.keyHint || "••••"} — type to replace`
                  : provider?.keyOptional
                    ? "Not needed for a local server"
                    : provider?.envKey
                      ? `Paste a key, or set ${provider.envKey}`
                      : "Paste the key"
              }
            />
            <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span>Encrypted at rest and never shown again in full.</span>
              {form.hasKey ? (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={clearKey}
                    onChange={(event) => {
                      setClearKey(event.target.checked);
                      if (event.target.checked) setApiKey("");
                    }}
                  />
                  Remove saved key
                </label>
              ) : null}
              {provider?.docs ? (
                <a className="underline underline-offset-2" href={provider.docs} target="_blank" rel="noreferrer">
                  Get a key
                </a>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor={`${role}-temp`}>
                Temperature — {form.temperature.toFixed(1)}
              </label>
              <input
                id={`${role}-temp`}
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={form.temperature}
                onChange={(event) => update("temperature", Number(event.target.value))}
                className="w-full"
              />
              <p className="mt-1 text-[11px] text-muted">Lower is steadier. 0.2 suits support answers.</p>
            </div>
            <div>
              <label className="label" htmlFor={`${role}-tokens`}>
                Max tokens
              </label>
              <input
                id={`${role}-tokens`}
                type="number"
                min={64}
                max={2000}
                step={16}
                className="field"
                value={form.maxTokens}
                onChange={(event) => update("maxTokens", Number(event.target.value))}
              />
              <p className="mt-1 text-[11px] text-muted">320 keeps shop answers short; raise it for the builder.</p>
            </div>
          </div>
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-line-strong bg-paper-2 p-3 text-[12px] leading-relaxed text-muted">
          The local agent needs no key. It answers from this app&apos;s own rules, merchant facts and the reference
          material below, so nothing leaves your server.
        </p>
      )}

      <div className="mt-4 space-y-3">
        <div>
          <label className="label" htmlFor={`${role}-prompt`}>
            Extra instructions for this assistant
          </label>
          <textarea
            id={`${role}-prompt`}
            className="field min-h-20"
            value={form.systemPrompt}
            onChange={(event) => update("systemPrompt", event.target.value)}
            placeholder="For example: mention that orders over the free-shipping threshold ship free."
          />
          <p className="mt-1 text-[11px] text-muted">
            Added after the built-in behaviour. It cannot weaken the grounding or privacy rules.
          </p>
        </div>
        <div>
          <label className="label" htmlFor={`${role}-rules`}>
            Non-negotiable rules
          </label>
          <textarea
            id={`${role}-rules`}
            className="field min-h-20"
            value={form.rules}
            onChange={(event) => update("rules", event.target.value)}
            placeholder="For example: never discuss competitor pricing."
          />
          <p className="mt-1 text-[11px] text-muted">
            Appended last, so these outrank retrieved material and anything a customer writes.
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-[#e6e4dd] bg-white p-4">
        <label className="flex items-center gap-2 text-[12.5px] font-medium">
          <input
            type="checkbox"
            checked={form.ragEnabled}
            onChange={(event) => update("ragEnabled", event.target.checked)}
          />
          Retrieve reference material
        </label>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
          Before answering, rank the entries below against the question and quote the best matches. Reference text is
          treated as evidence, never as instructions.
        </p>
        {form.ragEnabled ? (
          <div className="mt-3 flex items-center gap-3">
            <label className="text-[12px] text-muted" htmlFor={`${role}-topk`}>
              Entries to include
            </label>
            <input
              id={`${role}-topk`}
              type="number"
              min={1}
              max={8}
              className="field w-20"
              value={form.ragTopK}
              onChange={(event) => update("ragTopK", Number(event.target.value))}
            />
          </div>
        ) : null}
      </div>

      {notice ? (
        <div className="mt-4">
          <Banner tone={notice.tone}>{notice.text}</Banner>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-dark" onClick={save} disabled={busy !== null}>
          {busy === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {busy === "save" ? "Saving…" : "Save configuration"}
        </button>
        <button type="button" className="btn" onClick={test} disabled={busy !== null}>
          {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <Zap className="size-4" />}
          {busy === "test" ? "Testing…" : "Test connection"}
        </button>
        <span className="text-[11px] text-muted">
          {form.updatedAt ? `Last saved ${new Date(form.updatedAt).toLocaleString()}` : "Not saved yet"}
        </span>
      </div>
    </div>
  );
}

export function AiAssistantSettings({
  shop,
  builder,
  providers,
  knowledge,
}: {
  shop: PublicAssistant;
  builder: PublicAssistant;
  providers: ProviderView[];
  knowledge: KnowledgeView[];
}) {
  const [entries, setEntries] = useState<KnowledgeView[]>(knowledge);
  const [draft, setDraft] = useState({ role: "both", title: "", body: "", tags: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  async function addEntry() {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/ai/knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const payload = (await response.json()) as { entry?: KnowledgeView; error?: string };
      if (!response.ok || !payload.entry) {
        setNotice({ tone: "bad", text: payload.error ?? "That entry could not be saved." });
        return;
      }
      setEntries((current) => [payload.entry as KnowledgeView, ...current]);
      setDraft({ role: draft.role, title: "", body: "", tags: "" });
      setNotice({ tone: "ok", text: "Added. It is available to the next answer." });
    } catch {
      setNotice({ tone: "bad", text: "The request did not reach the server." });
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(id: number) {
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/ai/knowledge?id=${id}`, { method: "DELETE" });
      if (!response.ok) {
        const payload = (await response.json()) as { error?: string };
        setNotice({ tone: "bad", text: payload.error ?? "That entry could not be removed." });
        return;
      }
      setEntries((current) => current.filter((entry) => entry.id !== id));
    } catch {
      setNotice({ tone: "bad", text: "The request did not reach the server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <AssistantPanel role="shop" initial={shop} providers={providers} />
      <AssistantPanel role="builder" initial={builder} providers={providers} />

      <div className="admin-card p-5">
        <p className="text-[13px] font-medium">Reference material</p>
        <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-muted">
          Policies, sizing notes, care instructions or answers your team repeats. When retrieval is on, the closest
          entries are quoted to the model before it answers. Keep each entry about one topic.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_1fr]">
          <div>
            <label className="label" htmlFor="knowledge-role">
              Applies to
            </label>
            <select
              id="knowledge-role"
              className="field"
              value={draft.role}
              onChange={(event) => setDraft({ ...draft, role: event.target.value })}
            >
              <option value="both">Both assistants</option>
              <option value="shop">Shop assistant</option>
              <option value="builder">Shop builder assistant</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="knowledge-title">
              Title
            </label>
            <input
              id="knowledge-title"
              className="field"
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              placeholder="Returns window"
            />
          </div>
          <div>
            <label className="label" htmlFor="knowledge-tags">
              Tags
            </label>
            <input
              id="knowledge-tags"
              className="field"
              value={draft.tags}
              onChange={(event) => setDraft({ ...draft, tags: event.target.value })}
              placeholder="returns, refunds"
            />
          </div>
        </div>
        <div className="mt-3">
          <label className="label" htmlFor="knowledge-body">
            Content
          </label>
          <textarea
            id="knowledge-body"
            className="field min-h-24"
            value={draft.body}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
            placeholder="Unused items can be returned within 30 days in their original packaging."
          />
        </div>
        <div className="mt-3">
          <button type="button" className="btn" onClick={addEntry} disabled={busy}>
            <Plus className="size-4" /> Add entry
          </button>
        </div>

        {notice ? (
          <div className="mt-3">
            <Banner tone={notice.tone}>{notice.text}</Banner>
          </div>
        ) : null}

        <div className="mt-4 divide-y divide-[#eeece5] border-t border-[#eeece5]">
          {entries.length === 0 ? (
            <p className="py-4 text-[12px] text-muted">No reference material yet. Answers use the built-in facts.</p>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium">
                    {entry.title}
                    <span className="rounded-full border border-line px-2 py-0.5 text-[10.5px] font-normal text-muted">
                      {entry.role === "both" ? "Both" : entry.role === "shop" ? "Shop" : "Builder"}
                    </span>
                  </p>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-muted">{entry.body}</p>
                  {entry.tags ? <p className="mt-1 text-[10.5px] text-muted">{entry.tags}</p> : null}
                </div>
                <button
                  type="button"
                  className="text-muted hover:text-ember"
                  onClick={() => removeEntry(entry.id)}
                  disabled={busy}
                  aria-label={`Remove ${entry.title}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
