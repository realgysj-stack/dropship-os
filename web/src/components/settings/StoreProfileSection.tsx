import { useId, useState, type FormEvent } from "react";
import { BASE_PATH } from "../../router";
import { updateMerchantSettings } from "../../lib/api";
import { validateProfile, hasErrors, type ProfileDraft } from "../../lib/settings";
import type { MerchantSettings, MerchantSettingsPatch } from "../../lib/types";
import { CopyButton, FieldShell, SaveStatus, errorText, fieldErrorsOf, type SaveState } from "./shared";

const FIELD_ORDER = ["name", "tagline", "description", "themeColor", "currency", "supportEmail"] as const;

const CURRENCY_SUGGESTIONS = ["USD", "GBP", "EUR", "CAD", "AUD", "JPY"];

function draftFrom(data: MerchantSettings): ProfileDraft {
  return {
    name: data.store.name,
    tagline: data.store.tagline,
    description: data.store.description,
    themeColor: data.store.themeColor,
    currency: data.store.currency,
    supportEmail: data.settings.supportEmail,
  };
}

/**
 * The shop's public face. Every field is inline-editable and saved together, because a
 * merchant renaming a shop usually nudges the tagline at the same time. The address and
 * store code sit above the form as read-only facts with copy buttons.
 */
export function StoreProfileSection({
  token,
  data,
  onSaved,
}: {
  token: string;
  data: MerchantSettings;
  onSaved: (next: MerchantSettings) => void;
}) {
  const uid = useId();
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFrom(data));
  const [baseline, setBaseline] = useState<ProfileDraft>(() => draftFrom(data));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");

  const shopPath = `${BASE_PATH}/?store=${encodeURIComponent(data.store.slug)}`;
  const shopUrl = typeof window === "undefined" ? shopPath : `${window.location.origin}${shopPath}`;
  const colourValid = /^#[0-9a-fA-F]{6}$/.test(draft.themeColor.trim());

  const dirty =
    draft.name.trim().replace(/\s+/g, " ") !== baseline.name ||
    draft.tagline.trim() !== baseline.tagline ||
    draft.description.trim() !== baseline.description ||
    draft.themeColor.trim().toLowerCase() !== baseline.themeColor.toLowerCase() ||
    draft.currency.trim() !== baseline.currency ||
    draft.supportEmail.trim() !== baseline.supportEmail;

  function set<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setState("idle");
    setMessage("");
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function patchFor(next: ProfileDraft): MerchantSettingsPatch {
    const patch: MerchantSettingsPatch = {};
    const name = next.name.trim().replace(/\s+/g, " ");
    if (name !== baseline.name) patch.name = name;
    if (next.tagline.trim() !== baseline.tagline) patch.tagline = next.tagline.trim();
    if (next.description.trim() !== baseline.description) patch.description = next.description.trim();
    if (next.themeColor.trim().toLowerCase() !== baseline.themeColor.toLowerCase()) {
      patch.themeColor = next.themeColor.trim();
    }
    if (next.currency.trim() !== baseline.currency) patch.currency = next.currency.trim();
    if (next.supportEmail.trim() !== baseline.supportEmail) patch.supportEmail = next.supportEmail.trim();
    return patch;
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (state === "saving" || !dirty) return;

    const found = validateProfile(draft);
    if (hasErrors(found)) {
      setErrors(found);
      setState("error");
      setMessage("Check the highlighted fields.");
      const first = FIELD_ORDER.find((key) => found[key]);
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }

    setErrors({});
    setState("saving");
    setMessage("Saving…");
    try {
      const next = await updateMerchantSettings(token, patchFor(draft));
      onSaved(next);
      const applied = draftFrom(next);
      setDraft(applied);
      setBaseline(applied);
      setState("saved");
      setMessage("Saved. Your shopfront shows this now.");
    } catch (error) {
      const fieldErrors = fieldErrorsOf(error);
      setErrors(fieldErrors);
      setState("error");
      setMessage(
        errorText(error, "We couldn't save your shop details. Check your connection and try again."),
      );
      const first = FIELD_ORDER.find((key) => fieldErrors[key]);
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
    }
  }

  return (
    <>
      <section className="set-card" aria-labelledby={`${uid}-shop`}>
        <div className="set-card-head">
          <div>
            <h2 className="set-card-title" id={`${uid}-shop`}>
              Your shop
            </h2>
            <p className="set-card-note">
              The address shoppers get, and the code that stands in for it when someone reads it out.
            </p>
          </div>
        </div>
        <dl className="wiz-facts">
          <div className="wiz-fact">
            <dt>Public link</dt>
            <dd>
              <a className="wiz-fact-value wiz-mono" href={shopPath} target="_blank" rel="noreferrer">
                {shopPath}
              </a>
              <CopyButton label="Copy link" value={shopUrl} />
            </dd>
          </div>
          <div className="wiz-fact">
            <dt>Store code</dt>
            <dd>
              {data.store.code ? (
                <>
                  <span className="wiz-fact-value wiz-mono">{data.store.code}</span>
                  <CopyButton label="Copy code" value={data.store.code} />
                </>
              ) : (
                <span className="wiz-fact-note">No code on this shop yet.</span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <form className="set-card set-form" onSubmit={save} noValidate aria-labelledby={`${uid}-profile`}>
        <div className="set-card-head">
          <div>
            <h2 className="set-card-title" id={`${uid}-profile`}>
              Store profile
            </h2>
            <p className="set-card-note">
              What a shopper reads at the top of your shop. Changes appear the next time the page loads.
            </p>
          </div>
        </div>

        <div className="field-grid">
          <FieldShell id={`${uid}-name`} label="Shop name" error={errors.name}>
            <input
              id={`${uid}-name`}
              className="input"
              value={draft.name}
              maxLength={80}
              autoComplete="organization"
              onChange={(event) => set("name", event.target.value)}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-name-error` : undefined}
            />
          </FieldShell>

          <FieldShell id={`${uid}-tagline`} label="Tagline" hint="One line under the name. Optional." error={errors.tagline}>
            <input
              id={`${uid}-tagline`}
              className="input"
              value={draft.tagline}
              maxLength={120}
              onChange={(event) => set("tagline", event.target.value)}
              aria-invalid={errors.tagline ? true : undefined}
              aria-describedby={errors.tagline ? `${uid}-tagline-error` : undefined}
            />
          </FieldShell>

          <div className="field-span">
            <FieldShell
              id={`${uid}-description`}
              label="Description"
              hint={`${draft.description.trim().length} of 600 characters. Optional.`}
              error={errors.description}
            >
              <textarea
                id={`${uid}-description`}
                className="input textarea"
                value={draft.description}
                maxLength={600}
                onChange={(event) => set("description", event.target.value)}
                aria-invalid={errors.description ? true : undefined}
                aria-describedby={errors.description ? `${uid}-description-error` : undefined}
              />
            </FieldShell>
          </div>

          <div className="field">
            <label className="field-label" htmlFor={`${uid}-themeColor`}>
              Accent colour
            </label>
            <div className="set-color">
              <input
                type="color"
                className="set-color-swatch"
                aria-label="Pick an accent colour"
                value={colourValid ? draft.themeColor.toLowerCase() : "#e11d2a"}
                onChange={(event) => set("themeColor", event.target.value)}
              />
              <input
                id={`${uid}-themeColor`}
                className="input set-color-hex"
                value={draft.themeColor}
                maxLength={7}
                spellCheck={false}
                onChange={(event) => set("themeColor", event.target.value)}
                aria-invalid={errors.themeColor ? true : undefined}
                aria-describedby={errors.themeColor ? `${uid}-themeColor-error` : `${uid}-themeColor-hint`}
              />
            </div>
            <p className="field-hint" id={`${uid}-themeColor-hint`}>
              The storefront hero uses this colour. Hex, like #e11d2a.
            </p>
            {errors.themeColor ? (
              <p className="field-error" id={`${uid}-themeColor-error`}>
                {errors.themeColor}
              </p>
            ) : null}
          </div>

          <FieldShell id={`${uid}-currency`} label="Currency" hint="Three letters, like USD or GBP." error={errors.currency}>
            <input
              id={`${uid}-currency`}
              className="input"
              value={draft.currency}
              maxLength={3}
              list={`${uid}-currency-options`}
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(event) => set("currency", event.target.value.toUpperCase())}
              aria-invalid={errors.currency ? true : undefined}
              aria-describedby={errors.currency ? `${uid}-currency-error` : undefined}
            />
            <datalist id={`${uid}-currency-options`}>
              {CURRENCY_SUGGESTIONS.map((code) => (
                <option key={code} value={code} />
              ))}
            </datalist>
          </FieldShell>
        </div>

        <FieldShell
          id={`${uid}-supportEmail`}
          label="Support email"
          hint="Where shoppers write when something goes wrong. Optional."
          error={errors.supportEmail}
        >
          <input
            id={`${uid}-supportEmail`}
            className="input"
            type="email"
            value={draft.supportEmail}
            maxLength={254}
            autoComplete="email"
            onChange={(event) => set("supportEmail", event.target.value)}
            aria-invalid={errors.supportEmail ? true : undefined}
            aria-describedby={errors.supportEmail ? `${uid}-supportEmail-error` : undefined}
          />
        </FieldShell>

        <div className="set-actions">
          <button type="submit" className="btn btn-solid" disabled={!dirty || state === "saving"}>
            {state === "saving" ? "Saving…" : "Save profile"}
          </button>
          <SaveStatus state={state} message={message} />
        </div>
      </form>
    </>
  );
}
