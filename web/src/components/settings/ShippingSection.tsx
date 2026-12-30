import { useId, useState, type FormEvent } from "react";
import { updateMerchantSettings } from "../../lib/api";
import {
  centsToInput,
  currencySymbol,
  formatMoneyIn,
  hasErrors,
  parseMoneyInput,
  shippingFor,
  validatePolicy,
  type PolicyDraft,
} from "../../lib/settings";
import type { MerchantSettings, MerchantSettingsPatch } from "../../lib/types";
import { FieldShell, SaveStatus, errorText, fieldErrorsOf, type SaveState } from "./shared";

const COUNTRY_SUGGESTIONS: [string, string][] = [
  ["US", "United States"],
  ["GB", "United Kingdom"],
  ["CA", "Canada"],
  ["AU", "Australia"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["IT", "Italy"],
  ["ES", "Spain"],
  ["NL", "Netherlands"],
  ["IE", "Ireland"],
  ["JP", "Japan"],
  ["IN", "India"],
];

function draftFrom(data: MerchantSettings): PolicyDraft {
  return {
    flatRate: centsToInput(data.settings.flatRateCents),
    freeShippingThreshold: centsToInput(data.settings.freeShippingThresholdCents),
    processingDays: String(data.settings.processingDays),
    shipsFromCountry: data.settings.shipsFromCountry,
    returnWindowDays: String(data.settings.returnWindowDays),
  };
}

/** Guarantees the shop's own country survives even if it is not in the suggestion list. */
function countryOptions(current: string): [string, string][] {
  const code = current.trim().toUpperCase();
  if (!code || COUNTRY_SUGGESTIONS.some(([value]) => value === code)) return COUNTRY_SUGGESTIONS;
  return [[code, code], ...COUNTRY_SUGGESTIONS];
}

/**
 * Shipping, returns and the two dropship switches. The numbers save together with one
 * button; the switches save the instant they move, because a toggle that needs a second
 * confirm is a toggle nobody trusts.
 */
export function ShippingSection({
  token,
  data,
  onSaved,
}: {
  token: string;
  data: MerchantSettings;
  onSaved: (next: MerchantSettings) => void;
}) {
  const uid = useId();
  const currency = data.store.currency;
  const symbol = currencySymbol(currency);
  const [draft, setDraft] = useState<PolicyDraft>(() => draftFrom(data));
  const [baseline, setBaseline] = useState<PolicyDraft>(() => draftFrom(data));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<SaveState>("idle");
  const [message, setMessage] = useState("");

  const [toggles, setToggles] = useState({
    autoFulfil: data.settings.autoFulfil,
    autoSyncStock: data.settings.autoSyncStock,
  });
  const [pendingToggle, setPendingToggle] = useState<"" | "autoFulfil" | "autoSyncStock">("");
  const [toggleError, setToggleError] = useState("");

  const [sampleCart, setSampleCart] = useState("50.00");

  function moneyChanged(next: string, before: string): boolean {
    const parsed = parseMoneyInput(next);
    if (parsed === null) return true;
    return parsed !== parseMoneyInput(before);
  }

  const dirty =
    moneyChanged(draft.flatRate, baseline.flatRate) ||
    moneyChanged(draft.freeShippingThreshold, baseline.freeShippingThreshold) ||
    draft.processingDays.trim() !== baseline.processingDays ||
    draft.shipsFromCountry.trim().toUpperCase() !== baseline.shipsFromCountry.toUpperCase() ||
    draft.returnWindowDays.trim() !== baseline.returnWindowDays;

  function set<K extends keyof PolicyDraft>(key: K, value: string) {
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

  async function save(event: FormEvent) {
    event.preventDefault();
    if (state === "saving" || !dirty) return;

    const found = validatePolicy(draft);
    if (hasErrors(found)) {
      setErrors(found);
      setState("error");
      setMessage("Check the highlighted fields.");
      const first = Object.keys(found)[0];
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }

    const patch: MerchantSettingsPatch = {};
    if (moneyChanged(draft.flatRate, baseline.flatRate)) {
      patch.flatRateCents = parseMoneyInput(draft.flatRate) ?? 0;
    }
    if (moneyChanged(draft.freeShippingThreshold, baseline.freeShippingThreshold)) {
      patch.freeShippingThresholdCents = parseMoneyInput(draft.freeShippingThreshold) ?? 0;
    }
    if (draft.processingDays.trim() !== baseline.processingDays) {
      patch.processingDays = Number(draft.processingDays.trim());
    }
    if (draft.shipsFromCountry.trim().toUpperCase() !== baseline.shipsFromCountry.toUpperCase()) {
      patch.shipsFromCountry = draft.shipsFromCountry.trim().toUpperCase();
    }
    if (draft.returnWindowDays.trim() !== baseline.returnWindowDays) {
      patch.returnWindowDays = Number(draft.returnWindowDays.trim());
    }

    setErrors({});
    setState("saving");
    setMessage("Saving…");
    try {
      const next = await updateMerchantSettings(token, patch);
      onSaved(next);
      const applied = draftFrom(next);
      setDraft(applied);
      setBaseline(applied);
      setState("saved");
      setMessage("Saved. The till uses these numbers now.");
    } catch (error) {
      const fieldErrors = fieldErrorsOf(error);
      setErrors(fieldErrors);
      setState("error");
      setMessage(errorText(error, "We couldn't save your shipping settings. Please try again."));
      const first = Object.keys(fieldErrors)[0];
      if (first) document.getElementById(`${uid}-${first}`)?.focus();
    }
  }

  async function flip(key: "autoFulfil" | "autoSyncStock") {
    if (pendingToggle) return;
    const next = !toggles[key];
    setToggles((current) => ({ ...current, [key]: next }));
    setPendingToggle(key);
    setToggleError("");
    try {
      const patch: MerchantSettingsPatch =
        key === "autoFulfil" ? { autoFulfil: next } : { autoSyncStock: next };
      const updated = await updateMerchantSettings(token, patch);
      onSaved(updated);
      setToggles({
        autoFulfil: updated.settings.autoFulfil,
        autoSyncStock: updated.settings.autoSyncStock,
      });
    } catch (error) {
      setToggles((current) => ({ ...current, [key]: !next }));
      setToggleError(
        errorText(error, "We couldn't change that switch, so it is back where it was. Please try again."),
      );
    } finally {
      setPendingToggle("");
    }
  }

  const flat = parseMoneyInput(draft.flatRate);
  const threshold = parseMoneyInput(draft.freeShippingThreshold);
  const sample = parseMoneyInput(sampleCart);
  const previewReady = flat !== null && threshold !== null && sample !== null;

  return (
    <>
      <form className="set-card set-form" onSubmit={save} noValidate aria-labelledby={`${uid}-shipping`}>
        <div className="set-card-head">
          <div>
            <h2 className="set-card-title" id={`${uid}-shipping`}>
              Shipping and returns
            </h2>
            <p className="set-card-note">
              What a shopper pays to get an order, how long it takes, and how long they have to send it
              back. Amounts are in {currency}.
            </p>
          </div>
        </div>

        <div className="field-grid">
          <FieldShell
            id={`${uid}-flatRateCents`}
            label="Flat shipping rate"
            hint="Charged on every order that doesn't qualify for free shipping."
            error={errors.flatRateCents}
          >
            <div className="set-money">
              <span className="set-money-symbol" aria-hidden="true">
                {symbol}
              </span>
              <input
                id={`${uid}-flatRateCents`}
                className="input"
                inputMode="decimal"
                value={draft.flatRate}
                onChange={(event) => set("flatRate", event.target.value)}
                aria-invalid={errors.flatRateCents ? true : undefined}
                aria-describedby={errors.flatRateCents ? `${uid}-flatRateCents-error` : undefined}
              />
            </div>
          </FieldShell>

          <FieldShell
            id={`${uid}-freeShippingThresholdCents`}
            label="Free shipping over"
            hint="Set 0 to charge the flat rate on every order."
            error={errors.freeShippingThresholdCents}
          >
            <div className="set-money">
              <span className="set-money-symbol" aria-hidden="true">
                {symbol}
              </span>
              <input
                id={`${uid}-freeShippingThresholdCents`}
                className="input"
                inputMode="decimal"
                value={draft.freeShippingThreshold}
                onChange={(event) => set("freeShippingThreshold", event.target.value)}
                aria-invalid={errors.freeShippingThresholdCents ? true : undefined}
                aria-describedby={
                  errors.freeShippingThresholdCents ? `${uid}-freeShippingThresholdCents-error` : undefined
                }
              />
            </div>
          </FieldShell>

          <FieldShell
            id={`${uid}-processingDays`}
            label="Processing days"
            hint="Working days before an order leaves you."
            error={errors.processingDays}
          >
            <input
              id={`${uid}-processingDays`}
              className="input"
              inputMode="numeric"
              value={draft.processingDays}
              maxLength={2}
              onChange={(event) => set("processingDays", event.target.value)}
              aria-invalid={errors.processingDays ? true : undefined}
              aria-describedby={errors.processingDays ? `${uid}-processingDays-error` : undefined}
            />
          </FieldShell>

          <FieldShell
            id={`${uid}-shipsFromCountry`}
            label="Ships from"
            hint="Two-letter country code."
            error={errors.shipsFromCountry}
          >
            <input
              id={`${uid}-shipsFromCountry`}
              className="input"
              value={draft.shipsFromCountry}
              maxLength={2}
              list={`${uid}-country-options`}
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(event) => set("shipsFromCountry", event.target.value.toUpperCase())}
              aria-invalid={errors.shipsFromCountry ? true : undefined}
              aria-describedby={errors.shipsFromCountry ? `${uid}-shipsFromCountry-error` : undefined}
            />
            <datalist id={`${uid}-country-options`}>
              {countryOptions(draft.shipsFromCountry).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </datalist>
          </FieldShell>

          <FieldShell
            id={`${uid}-returnWindowDays`}
            label="Return window"
            hint="Days after delivery. Set 0 for no returns."
            error={errors.returnWindowDays}
          >
            <input
              id={`${uid}-returnWindowDays`}
              className="input"
              inputMode="numeric"
              value={draft.returnWindowDays}
              maxLength={3}
              onChange={(event) => set("returnWindowDays", event.target.value)}
              aria-invalid={errors.returnWindowDays ? true : undefined}
              aria-describedby={errors.returnWindowDays ? `${uid}-returnWindowDays-error` : undefined}
            />
          </FieldShell>
        </div>

        <div className="set-preview">
          <p className="set-preview-title">What a shopper pays</p>
          <div className="set-preview-sample">
            <label className="field-label" htmlFor={`${uid}-sampleCart`}>
              Try a cart of
            </label>
            <div className="set-money set-money-sm">
              <span className="set-money-symbol" aria-hidden="true">
                {symbol}
              </span>
              <input
                id={`${uid}-sampleCart`}
                className="input"
                inputMode="decimal"
                value={sampleCart}
                onChange={(event) => setSampleCart(event.target.value)}
              />
            </div>
          </div>
          <p className="set-preview-line" role="status" aria-live="polite">
            {previewReady && sample !== null && flat !== null && threshold !== null ? (
              <>
                A <strong>{formatMoneyIn(sample, currency)}</strong> cart pays{" "}
                <strong>{formatMoneyIn(shippingFor(sample, flat, threshold), currency)}</strong> shipping.
              </>
            ) : (
              "Enter a flat rate and a cart total to see the preview."
            )}
          </p>
          <p className="set-preview-note">
            {threshold === null
              ? "The threshold needs a number before the rule can show."
              : threshold > 0
                ? `Free from ${formatMoneyIn(threshold, currency)}; the flat rate applies below that.`
                : "No free-shipping threshold, so every order pays the flat rate."}{" "}
            Worked out here as you type; the till applies the same rule at checkout.
          </p>
        </div>

        <div className="set-actions">
          <button type="submit" className="btn btn-solid" disabled={!dirty || state === "saving"}>
            {state === "saving" ? "Saving…" : "Save shipping"}
          </button>
          <SaveStatus state={state} message={message} />
        </div>
      </form>

      <section className="set-card set-form" aria-labelledby={`${uid}-automation`}>
        <div className="set-card-head">
          <div>
            <h2 className="set-card-title" id={`${uid}-automation`}>
              Dropshipping automation
            </h2>
            <p className="set-card-note">
              Two switches, each saving the moment you flip it. Nothing here contacts a supplier.
            </p>
          </div>
        </div>

        <PolicyToggle
          id={`${uid}-autoFulfil`}
          label="Automatic fulfilment"
          description="Marks a paid order ready to fulfil without you opening it. It does not place the order with a supplier, and no tracking is sent for you — those stay manual."
          checked={toggles.autoFulfil}
          disabled={pendingToggle !== ""}
          onChange={() => void flip("autoFulfil")}
        />

        <PolicyToggle
          id={`${uid}-autoSyncStock`}
          label="Automatic stock sync"
          description="Keeps the quantities on your shelf in step with the catalogue's stock counts as they change. It does not pull live numbers from a supplier's own system."
          checked={toggles.autoSyncStock}
          disabled={pendingToggle !== ""}
          onChange={() => void flip("autoSyncStock")}
        />

        <p className="set-status is-error" role="status" aria-live="polite">
          {toggleError}
        </p>
      </section>
    </>
  );
}

function PolicyToggle({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <div className="set-toggle-row">
      <div className="set-toggle-copy">
        <span className="set-toggle-label" id={`${id}-label`}>
          {label}
        </span>
        <p className="set-toggle-note" id={`${id}-note`}>
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-note`}
        className="set-switch"
        disabled={disabled}
        onClick={onChange}
      >
        <span className="set-switch-track" aria-hidden="true">
          <span className="set-switch-thumb" />
        </span>
        <span className="set-switch-state">{checked ? "On" : "Off"}</span>
      </button>
    </div>
  );
}
