import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  createMerchantCredential,
  deleteMerchantCredential,
  getMerchantCredentials,
} from "../../lib/api";
import { formatDate } from "../../lib/format";
import { hasErrors, validateCredential, type CredentialDraft } from "../../lib/settings";
import type { MerchantCredential } from "../../lib/types";
import { EmptyState, ErrorNotice, Skeleton } from "../ui";
import { FieldShell, errorText, fieldErrorsOf } from "./shared";

const PROVIDER_SUGGESTIONS = [
  "aliexpress-dsers",
  "cj-dropshipping",
  "zendrop",
  "spocket",
  "printful",
  "printify",
  "autods",
  "syncee",
  "bigbuy",
];

const EMPTY_DRAFT: CredentialDraft = { provider: "", label: "", secret: "" };

type LoadState = {
  status: "loading" | "ready" | "error" | "unavailable";
  credentials: MerchantCredential[];
  configured: boolean;
  error: string;
};

/**
 * Supplier API secrets, stored encrypted by the server. The secret itself is write-only:
 * it is typed once, sent once, and never comes back — the list only ever shows the last
 * four characters. When the server has no encryption key, the whole form says so and stays
 * disabled rather than pretending a secret was kept.
 */
export function CredentialsSection({ token }: { token: string }) {
  const uid = useId();
  const [state, setState] = useState<LoadState>({
    status: "loading",
    credentials: [],
    configured: false,
    error: "",
  });
  const [draft, setDraft] = useState<CredentialDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [flash, setFlash] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [rowError, setRowError] = useState("");
  const flashTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    },
    [],
  );

  function announce(message: string) {
    setFlash(message);
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => {
      setFlash("");
      flashTimer.current = null;
    }, 5000);
  }

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setState((current) => ({ ...current, status: "loading", error: "" }));
      try {
        const data = await getMerchantCredentials(token);
        setState({
          status: "ready",
          credentials: data.credentials,
          configured: data.configured,
          error: "",
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 503) {
          setState({
            status: "unavailable",
            credentials: [],
            configured: false,
            error: errorText(error, "Credential storage is not configured on this shop."),
          });
          return;
        }
        setState((current) => ({
          status: current.credentials.length ? "ready" : "error",
          credentials: current.credentials,
          configured: current.configured,
          error: errorText(error, "We couldn't load your credentials. Please try again."),
        }));
      }
    },
    [token],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const formDisabled = state.status !== "ready" || !state.configured;

  function set<K extends keyof CredentialDraft>(key: K, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFormError("");
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy || formDisabled) return;

    const found = validateCredential(draft);
    if (hasErrors(found)) {
      setErrors(found);
      setFormError("Check the highlighted fields.");
      const first = ["provider", "label", "secret"].find((key) => found[key]);
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }

    setErrors({});
    setFormError("");
    setBusy(true);
    try {
      await createMerchantCredential(token, {
        provider: draft.provider.trim(),
        label: draft.label.trim(),
        secret: draft.secret,
      });
      const saved = `${draft.provider.trim()} · ${draft.label.trim()}`;
      setDraft(EMPTY_DRAFT);
      announce(`${saved} is saved. Only the last four characters are shown from now on.`);
      await load(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 503) {
        setState((current) => ({
          ...current,
          status: "unavailable",
          configured: false,
          error: errorText(error, "Credential storage is not configured on this shop."),
        }));
        setFormError("Nothing was stored: this shop's server has no credential key configured.");
      } else {
        const fieldErrors = fieldErrorsOf(error);
        setErrors(fieldErrors);
        setFormError(errorText(error, "We couldn't store that credential. Please try again."));
        const first = ["provider", "label", "secret"].find((key) => fieldErrors[key]);
        if (first) document.getElementById(`${uid}-${first}`)?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(credential: MerchantCredential) {
    if (deletingId !== null) return;
    setDeletingId(credential.id);
    setRowError("");
    try {
      await deleteMerchantCredential(token, credential.id);
      setState((current) => ({
        ...current,
        credentials: current.credentials.filter((row) => row.id !== credential.id),
      }));
      setConfirmingId(null);
      announce(`${credential.provider} · ${credential.label} is deleted. It can no longer be used.`);
    } catch (error) {
      setRowError(
        errorText(error, `We couldn't delete ${credential.label}. Please try again.`),
      );
    } finally {
      setDeletingId(null);
    }
  }

  const loading = state.status === "loading" && state.credentials.length === 0;

  return (
    <>
      <section className="set-card" aria-labelledby={`${uid}-list`}>
        <div className="set-card-head">
          <div>
            <h2 className="set-card-title" id={`${uid}-list`}>
              Supplier credentials
            </h2>
            <p className="set-card-note">
              API secrets for your suppliers, encrypted before they are stored. The secret is write-only:
              once saved, only its last four characters can ever be shown.
            </p>
          </div>
        </div>

        <p className="set-status is-saved" role="status" aria-live="polite">
          {flash}
        </p>

        {rowError ? (
          <p className="field-error set-row-error" role="alert">
            {rowError}
          </p>
        ) : null}

        {loading ? (
          <div className="set-skeleton" aria-hidden="true">
            <Skeleton className="skeleton-line" style={{ width: "38%", height: 18 }} />
            <Skeleton className="skeleton-line" style={{ width: "58%" }} />
            <Skeleton className="skeleton-line" style={{ width: "46%" }} />
            <span className="sr-only" role="status">
              Loading your credentials
            </span>
          </div>
        ) : null}

        {state.status === "error" ? (
          <ErrorNotice
            title="We couldn't load your credentials"
            message={state.error}
            onRetry={() => void load()}
          />
        ) : null}

        {state.status === "unavailable" ? (
          <ErrorNotice
            title="Credentials can't be stored yet"
            message={`${state.error} Nothing has been lost — when the server has a credential key, this page unlocks.`}
            onRetry={() => void load()}
            retryLabel="Check again"
          />
        ) : null}

        {state.status === "ready" && state.credentials.length === 0 ? (
          <EmptyState
            title="No credentials yet"
            message="A credential is a supplier's API secret, kept so your shop can use it without anyone retyping it. Add one below and only the last four characters stay visible."
          />
        ) : null}

        {state.credentials.length > 0 ? (
          <ul className="set-list">
            {state.credentials.map((credential) => (
              <li className="set-row" key={credential.id}>
                <div className="set-row-main">
                  <div className="set-row-top">
                    <span className="set-credential-provider">{credential.provider}</span>
                    <span className="set-badge is-muted">{credential.label}</span>
                  </div>
                  <p className="set-row-meta">
                    Secret ending in <span className="set-mono">{credential.last4}</span>
                    {credential.updatedAt ? ` · Updated ${formatDate(credential.updatedAt)}` : null}
                  </p>
                </div>

                {confirmingId === credential.id ? (
                  <div
                    className="set-confirm"
                    role="group"
                    aria-label={`Delete ${credential.label}?`}
                  >
                    <p className="set-confirm-text">Delete {credential.label}?</p>
                    <div className="set-confirm-actions">
                      <button
                        type="button"
                        className="btn btn-solid btn-sm"
                        disabled={deletingId === credential.id}
                        onClick={() => void remove(credential)}
                      >
                        {deletingId === credential.id ? "Deleting…" : "Delete credential"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        disabled={deletingId === credential.id}
                        onClick={() => setConfirmingId(null)}
                      >
                        Keep it
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="set-row-side">
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      onClick={() => {
                        setRowError("");
                        setConfirmingId(credential.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <form className="set-card set-form" onSubmit={add} noValidate aria-labelledby={`${uid}-add`}>
        <div className="set-card-head">
          <div>
            <h2 className="set-card-title" id={`${uid}-add`}>
              Add a credential
            </h2>
            <p className="set-card-note">
              The secret is encrypted before it is stored and is never shown again — not to you and not to us.
            </p>
          </div>
        </div>

        {state.status === "ready" && !state.configured ? (
          <p className="wiz-inline-note">
            This shop can't store credentials yet: the server has no encryption key configured, so a secret
            would have nowhere safe to go. Nothing is being saved. Ask your operator to set the credential
            key, then reload this page.
          </p>
        ) : null}

        {state.status === "unavailable" ? (
          <p className="wiz-inline-note">
            Credential storage is switched off on this shop's server. The form stays disabled so nothing
            can be half-saved.
          </p>
        ) : null}

        <div className="field-grid">
          <FieldShell
            id={`${uid}-provider`}
            label="Provider"
            hint="The supplier's short name, like cj-dropshipping."
            error={errors.provider}
          >
            <input
              id={`${uid}-provider`}
              className="input"
              value={draft.provider}
              maxLength={40}
              list={`${uid}-provider-options`}
              autoComplete="off"
              spellCheck={false}
              disabled={formDisabled}
              onChange={(event) => set("provider", event.target.value)}
              aria-invalid={errors.provider ? true : undefined}
              aria-describedby={errors.provider ? `${uid}-provider-error` : undefined}
            />
            <datalist id={`${uid}-provider-options`}>
              {PROVIDER_SUGGESTIONS.map((provider) => (
                <option key={provider} value={provider} />
              ))}
            </datalist>
          </FieldShell>

          <FieldShell
            id={`${uid}-label`}
            label="Label"
            hint="What this key is for, so you can tell two apart."
            error={errors.label}
          >
            <input
              id={`${uid}-label`}
              className="input"
              value={draft.label}
              maxLength={60}
              autoComplete="off"
              disabled={formDisabled}
              onChange={(event) => set("label", event.target.value)}
              aria-invalid={errors.label ? true : undefined}
              aria-describedby={errors.label ? `${uid}-label-error` : undefined}
            />
          </FieldShell>

          <div className="field-span">
            <FieldShell
              id={`${uid}-secret`}
              label="API secret"
              hint="Pasted once. It is encrypted, write-only, and only its last four characters are kept in view."
              error={errors.secret}
            >
              <input
                id={`${uid}-secret`}
                className="input"
                type="password"
                value={draft.secret}
                maxLength={2000}
                autoComplete="off"
                spellCheck={false}
                disabled={formDisabled}
                onChange={(event) => set("secret", event.target.value)}
                aria-invalid={errors.secret ? true : undefined}
                aria-describedby={errors.secret ? `${uid}-secret-error` : undefined}
              />
            </FieldShell>
          </div>
        </div>

        {formError ? (
          <p className="field-error" role="alert">
            {formError}
          </p>
        ) : null}

        <div className="set-actions">
          <button type="submit" className="btn btn-solid" disabled={formDisabled || busy}>
            {busy ? "Saving…" : "Save credential"}
          </button>
          <p className="set-status">Only the last four characters are shown after saving.</p>
        </div>
      </form>
    </>
  );
}
