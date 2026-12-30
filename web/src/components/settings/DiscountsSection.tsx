import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  createMerchantDiscount,
  deleteMerchantDiscount,
  listMerchantDiscounts,
  updateMerchantDiscount,
} from "../../lib/api";
import { formatDate } from "../../lib/format";
import {
  DISCOUNT_CODE_RE,
  MAX_FIXED_DISCOUNT_CENTS,
  MAX_MIN_SUBTOTAL_CENTS,
  MAX_USES_LIMIT,
  currencySymbol,
  discountAmountFor,
  discountValueLabel,
  expiryInputIsFuture,
  expiryIsPast,
  formatMoneyIn,
  hasErrors,
  parseMoneyInput,
  suggestDiscountCode,
  toExpiryIso,
} from "../../lib/settings";
import type { MerchantDiscount, MerchantDiscountInput } from "../../lib/types";
import { EmptyState, ErrorNotice, Skeleton } from "../ui";
import { FieldShell, errorText, fieldErrorsOf } from "./shared";

type ListState = {
  status: "loading" | "ready" | "error";
  discounts: MerchantDiscount[];
  error: string;
};

/**
 * The shop's own discount codes. The list is the page; creating one opens a small
 * one-decision-per-screen flow with every default already chosen, so a merchant can tap
 * straight through to a working WELCOME10-style code or stop and change any part of it.
 */
export function DiscountsSection({
  token,
  currency,
  shopName,
}: {
  token: string;
  currency: string;
  shopName: string;
}) {
  const [state, setState] = useState<ListState>({ status: "loading", discounts: [], error: "" });
  const [flash, setFlash] = useState("");
  const [rowError, setRowError] = useState("");
  const [creating, setCreating] = useState(false);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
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
    }, 4500);
  }

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setState((current) => ({ ...current, status: "loading", error: "" }));
      try {
        const discounts = await listMerchantDiscounts(token);
        setState({ status: "ready", discounts, error: "" });
      } catch (error) {
        setState((current) => ({
          status: current.discounts.length ? "ready" : "error",
          discounts: current.discounts,
          error: errorText(error, "We couldn't load your discount codes. Please try again."),
        }));
      }
    },
    [token],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleActive(discount: MerchantDiscount) {
    if (busyId !== null) return;
    const next = !discount.active;
    setBusyId(discount.id);
    setRowError("");
    setState((current) => ({
      ...current,
      discounts: current.discounts.map((row) => (row.id === discount.id ? { ...row, active: next } : row)),
    }));
    try {
      await updateMerchantDiscount(token, discount.id, { active: next });
      announce(`${discount.code} is ${next ? "live" : "paused"}.`);
    } catch (error) {
      setState((current) => ({
        ...current,
        discounts: current.discounts.map((row) =>
          row.id === discount.id ? { ...row, active: discount.active } : row,
        ),
      }));
      setRowError(
        errorText(error, `We couldn't change ${discount.code}, so it is back where it was. Please try again.`),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function remove(discount: MerchantDiscount) {
    if (busyId !== null) return;
    setBusyId(discount.id);
    setRowError("");
    try {
      await deleteMerchantDiscount(token, discount.id);
      setState((current) => ({
        ...current,
        discounts: current.discounts.filter((row) => row.id !== discount.id),
      }));
      setConfirmingId(null);
      announce(`${discount.code} is deleted. It stops working at checkout immediately.`);
    } catch (error) {
      setRowError(errorText(error, `We couldn't delete ${discount.code}. Please try again.`));
    } finally {
      setBusyId(null);
    }
  }

  const codes = state.discounts.map((discount) => discount.code);

  return (
    <section className="set-card" aria-labelledby="discounts-title">
      <div className="set-card-head">
        <div>
          <h2 className="set-card-title" id="discounts-title">
            Discount codes
          </h2>
          <p className="set-card-note">
            A code takes money off a shopper's basket at checkout. It does nothing until a shopper types it.
          </p>
        </div>
        {!creating ? (
          <button type="button" className="btn btn-solid btn-sm" onClick={() => setCreating(true)}>
            New code
          </button>
        ) : null}
      </div>

      <p className="set-status is-saved" role="status" aria-live="polite">
        {flash}
      </p>

      {rowError ? (
        <p className="field-error set-row-error" role="alert">
          {rowError}
        </p>
      ) : null}

      {creating ? (
        <NewDiscountFlow
          token={token}
          currency={currency}
          shopName={shopName}
          existingCodes={codes}
          onCancel={() => setCreating(false)}
          onCreated={(code) => {
            setCreating(false);
            announce(`${code} is created and live. Shoppers can use it now.`);
            void load(true);
          }}
        />
      ) : null}

      {state.status === "loading" && state.discounts.length === 0 ? (
        <div className="set-skeleton" aria-hidden="true">
          <Skeleton className="skeleton-line" style={{ width: "34%", height: 18 }} />
          <Skeleton className="skeleton-line" style={{ width: "62%" }} />
          <Skeleton className="skeleton-line" style={{ width: "54%" }} />
          <span className="sr-only" role="status">
            Loading your discount codes
          </span>
        </div>
      ) : null}

      {state.status === "error" ? (
        <ErrorNotice
          title="We couldn't load your codes"
          message={state.error}
          onRetry={() => void load()}
        />
      ) : null}

      {state.status === "ready" && state.discounts.length === 0 && !creating ? (
        <EmptyState
          title="No codes yet"
          message="A discount code is a short word a shopper types at checkout to pay less — a welcome offer, a thank-you, or a nudge to spend a little more. Create one and it starts working straight away."
        >
          <button type="button" className="btn btn-solid" onClick={() => setCreating(true)}>
            Create your first code
          </button>
        </EmptyState>
      ) : null}

      {state.discounts.length > 0 ? (
        <ul className="set-list">
          {state.discounts.map((discount) => {
            const expired = expiryIsPast(discount.expiresAt);
            const meta = [
              discount.minSubtotalCents > 0
                ? `Min ${formatMoneyIn(discount.minSubtotalCents, currency)}`
                : "No minimum",
              discount.maxUses === null
                ? discount.uses === 0
                  ? "No uses yet"
                  : `${discount.uses} used`
                : `${discount.uses} of ${discount.maxUses} used`,
              discount.expiresAt
                ? `${expired ? "Expired" : "Expires"} ${formatDate(discount.expiresAt)}`
                : "No expiry",
            ];
            return (
              <li className="set-row" key={discount.id}>
                <div className="set-row-main">
                  <div className="set-row-top">
                    <span className="set-code">{discount.code}</span>
                    <span className="set-badge">{discountValueLabel(discount.type, discount.value, currency)}</span>
                    {!discount.active ? <span className="set-badge is-muted">Paused</span> : null}
                    {expired ? <span className="set-badge is-warn">Expired</span> : null}
                  </div>
                  <p className="set-row-meta">{meta.join(" · ")}</p>
                  <p className="set-row-shopper">
                    A shopper spending {formatMoneyIn(Math.max(4000, discount.minSubtotalCents), currency)} pays{" "}
                    {formatMoneyIn(
                      Math.max(4000, discount.minSubtotalCents) -
                        discountAmountFor(
                          discount.type,
                          discount.value,
                          Math.max(4000, discount.minSubtotalCents),
                        ),
                      currency,
                    )}{" "}
                    with this code.
                  </p>
                </div>

                {confirmingId === discount.id ? (
                  <div className="set-confirm" role="group" aria-label={`Delete ${discount.code}?`}>
                    <p className="set-confirm-text">Delete {discount.code}?</p>
                    <div className="set-confirm-actions">
                      <button
                        type="button"
                        className="btn btn-solid btn-sm"
                        disabled={busyId === discount.id}
                        onClick={() => void remove(discount)}
                      >
                        {busyId === discount.id ? "Deleting…" : "Delete code"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-quiet btn-sm"
                        disabled={busyId === discount.id}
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
                      role="switch"
                      aria-checked={discount.active}
                      aria-label={`${discount.code} active`}
                      className="set-switch"
                      disabled={busyId === discount.id}
                      onClick={() => void toggleActive(discount)}
                    >
                      <span className="set-switch-track" aria-hidden="true">
                        <span className="set-switch-thumb" />
                      </span>
                      <span className="set-switch-label" aria-hidden="true">
                        Active
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-quiet btn-sm"
                      onClick={() => {
                        setRowError("");
                        setConfirmingId(discount.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------- new code flow */

const STEPS = [
  { id: "code", label: "The code" },
  { id: "amount", label: "How much off" },
  { id: "minimum", label: "Minimum spend" },
  { id: "limit", label: "Usage" },
  { id: "expiry", label: "Expiry" },
  { id: "review", label: "Review" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

const TITLES: Record<StepId, string> = {
  code: "What should shoppers type?",
  amount: "How much comes off?",
  minimum: "Is there a minimum spend?",
  limit: "How many times can it be used?",
  expiry: "When does it end?",
  review: "Ready to create it?",
};

const LEDES: Record<StepId, string> = {
  code: "We've picked something friendly. Keep it or type your own.",
  amount: "Ten percent is the usual welcome. Change it if you like.",
  minimum: "No minimum means any basket can use it.",
  limit: "No limit means it keeps working until you pause it.",
  expiry: "No expiry means it runs until you pause or delete it.",
  review: "Check it over. Nothing is live until you create it.",
};

/** Which step owns a field the server rejected, so a 400 lands the merchant on the right screen. */
function stepForField(field: string): number | null {
  switch (field) {
    case "code":
      return 0;
    case "type":
    case "value":
      return 1;
    case "minSubtotalCents":
      return 2;
    case "maxUses":
      return 3;
    case "expiresAt":
      return 4;
    default:
      return null;
  }
}

function defaultExpiryDate(): string {
  return new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
}

function tomorrowDate(): string {
  return new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
}

function NewDiscountFlow({
  token,
  currency,
  shopName,
  existingCodes,
  onCreated,
  onCancel,
}: {
  token: string;
  currency: string;
  shopName: string;
  existingCodes: string[];
  onCreated: (code: string) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [stepIndex, setStepIndex] = useState(0);
  const [code, setCode] = useState(() => suggestDiscountCode(shopName, existingCodes));
  const [type, setType] = useState<"percent" | "fixed">("percent");
  const [percent, setPercent] = useState("10");
  const [amount, setAmount] = useState("5.00");
  const [minMode, setMinMode] = useState<"none" | "set">("none");
  const [minimum, setMinimum] = useState("25.00");
  const [limitMode, setLimitMode] = useState<"none" | "set">("none");
  const [limit, setLimit] = useState("100");
  const [expiryMode, setExpiryMode] = useState<"none" | "set">("none");
  const [expiry, setExpiry] = useState(defaultExpiryDate);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const firstRender = useRef(true);

  const step = STEPS[stepIndex]!;
  const symbol = currencySymbol(currency);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    titleRef.current?.focus({ preventScroll: false });
  }, [stepIndex]);

  function validateStep(index: number): Record<string, string> {
    const found: Record<string, string> = {};
    const id = STEPS[index]!.id;
    if (id === "code") {
      if (!DISCOUNT_CODE_RE.test(code.trim())) {
        found.code = "Use 3 to 24 letters, digits, dashes or underscores.";
      }
    }
    if (id === "amount") {
      if (type === "percent") {
        const value = Number(percent.trim());
        if (!/^\d{1,3}$/.test(percent.trim()) || value < 1 || value > 100) {
          found.value = "Enter a percentage between 1 and 100.";
        }
      } else {
        const cents = parseMoneyInput(amount);
        if (cents === null || cents < 1 || cents > MAX_FIXED_DISCOUNT_CENTS) {
          found.value = "Enter an amount above zero, up to 100,000.00.";
        }
      }
    }
    if (id === "minimum" && minMode === "set") {
      const cents = parseMoneyInput(minimum);
      if (cents === null || cents < 0 || cents > MAX_MIN_SUBTOTAL_CENTS) {
        found.minSubtotalCents = "Enter a minimum spend, or choose no minimum.";
      }
    }
    if (id === "limit" && limitMode === "set") {
      const uses = Number(limit.trim());
      if (!/^\d{1,6}$/.test(limit.trim()) || uses < 1 || uses > MAX_USES_LIMIT) {
        found.maxUses = `Use between 1 and ${MAX_USES_LIMIT} uses, or choose no limit.`;
      }
    }
    if (id === "expiry" && expiryMode === "set" && !expiryInputIsFuture(expiry)) {
      found.expiresAt = "Pick a date in the future.";
    }
    return found;
  }

  function next() {
    const found = validateStep(stepIndex);
    if (hasErrors(found)) {
      setErrors(found);
      return;
    }
    setErrors({});
    setSubmitError("");
    setStepIndex((index) => Math.min(index + 1, STEPS.length - 1));
  }

  function back() {
    setErrors({});
    setSubmitError("");
    setStepIndex((index) => Math.max(index - 1, 0));
  }

  async function create() {
    if (busy) return;
    for (let index = 0; index < STEPS.length - 1; index += 1) {
      const found = validateStep(index);
      if (hasErrors(found)) {
        setErrors(found);
        setStepIndex(index);
        setSubmitError("Check the highlighted field before creating the code.");
        return;
      }
    }

    const value = type === "percent" ? Number(percent.trim()) : (parseMoneyInput(amount) ?? 0);
    const input: MerchantDiscountInput = {
      code: code.trim().toUpperCase(),
      type,
      value,
      minSubtotalCents: minMode === "set" ? (parseMoneyInput(minimum) ?? 0) : 0,
      maxUses: limitMode === "set" ? Number(limit.trim()) : null,
      expiresAt: expiryMode === "set" ? toExpiryIso(expiry) : null,
    };

    setBusy(true);
    setSubmitError("");
    setErrors({});
    try {
      await createMerchantDiscount(token, input);
      onCreated(input.code);
    } catch (error) {
      const fieldErrors = fieldErrorsOf(error);
      setErrors(fieldErrors);
      setSubmitError(errorText(error, "We couldn't create that code. Please try again."));
      const first = Object.keys(fieldErrors)[0];
      const target = first === undefined ? null : stepForField(first);
      if (target !== null) setStepIndex(target);
    } finally {
      setBusy(false);
    }
  }

  const percentValue = Number(percent.trim());
  const amountCents = parseMoneyInput(amount);
  const minimumCents = minMode === "set" ? parseMoneyInput(minimum) : 0;
  const valueValid =
    type === "percent"
      ? /^\d{1,3}$/.test(percent.trim()) && percentValue >= 1 && percentValue <= 100
      : amountCents !== null && amountCents >= 1;
  const exampleReady = valueValid && (minMode !== "set" || minimumCents !== null);
  const exampleBasket = Math.max(4000, minMode === "set" && minimumCents !== null ? minimumCents : 0);
  const exampleOff = type === "percent" ? discountAmountFor("percent", percentValue, exampleBasket) : (amountCents ?? 0);

  return (
    <section className="set-flow" aria-labelledby={`${uid}-flow-title`}>
      <div className="wiz-progress">
        <p className="wiz-progress-text">
          Step {stepIndex + 1} of {STEPS.length} — {step.label}
        </p>
        <ol className="wiz-progress-track" aria-hidden="true">
          {STEPS.map((entry, index) => (
            <li
              key={entry.id}
              className={`wiz-progress-dot${index < stepIndex ? " is-done" : ""}${
                index === stepIndex ? " is-now" : ""
              }`}
            >
              {index + 1}
            </li>
          ))}
        </ol>
      </div>

      <h3 className="set-flow-title" id={`${uid}-flow-title`} ref={titleRef} tabIndex={-1}>
        {TITLES[step.id]}
      </h3>
      <p className="set-flow-lede">{LEDES[step.id]}</p>

      {submitError ? (
        <p className="field-error" role="alert">
          {submitError}
        </p>
      ) : null}

      {step.id === "code" ? (
        <div className="set-flow-body">
          <FieldShell
            id={`${uid}-code`}
            label="Discount code"
            hint="Letters, numbers, dashes and underscores. 3 to 24 characters."
            error={errors.code}
          >
            <div className="set-code-row">
              <input
                id={`${uid}-code`}
                className="input set-code-input"
                value={code}
                maxLength={24}
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                aria-invalid={errors.code ? true : undefined}
                aria-describedby={errors.code ? `${uid}-code-error` : undefined}
              />
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setCode(suggestDiscountCode(shopName, [...existingCodes, code]))}
              >
                Suggest another
              </button>
            </div>
          </FieldShell>
          <p className="set-flow-note">
            Shoppers type this at checkout, so short and easy to spell wins. It is not case sensitive.
          </p>
        </div>
      ) : null}

      {step.id === "amount" ? (
        <div className="set-flow-body">
          <div className="set-choices" role="group" aria-label="Kind of discount">
            <button
              type="button"
              className={`set-choice${type === "percent" ? " is-active" : ""}`}
              aria-pressed={type === "percent"}
              onClick={() => setType("percent")}
            >
              <span className="set-choice-title">A percentage off</span>
              <span className="set-choice-note">Ten percent is the usual welcome offer.</span>
            </button>
            <button
              type="button"
              className={`set-choice${type === "fixed" ? " is-active" : ""}`}
              aria-pressed={type === "fixed"}
              onClick={() => setType("fixed")}
            >
              <span className="set-choice-title">An amount off</span>
              <span className="set-choice-note">A set sum off the whole basket.</span>
            </button>
          </div>

          {type === "percent" ? (
            <FieldShell id={`${uid}-value`} label="Percentage off" error={errors.value}>
              <div className="set-money set-money-suffix">
                <span className="set-money-symbol" aria-hidden="true">
                  %
                </span>
                <input
                  id={`${uid}-value`}
                  className="input"
                  inputMode="numeric"
                  value={percent}
                  maxLength={3}
                  onChange={(event) => setPercent(event.target.value.replace(/[^\d]/g, ""))}
                  aria-invalid={errors.value ? true : undefined}
                  aria-describedby={errors.value ? `${uid}-value-error` : undefined}
                />
              </div>
            </FieldShell>
          ) : (
            <FieldShell id={`${uid}-value`} label={`Amount off (${currency})`} error={errors.value}>
              <div className="set-money">
                <span className="set-money-symbol" aria-hidden="true">
                  {symbol}
                </span>
                <input
                  id={`${uid}-value`}
                  className="input"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  aria-invalid={errors.value ? true : undefined}
                  aria-describedby={errors.value ? `${uid}-value-error` : undefined}
                />
              </div>
            </FieldShell>
          )}

          <ShopperExample
            code={code.trim().toUpperCase()}
            basketCents={exampleBasket}
            offCents={exampleOff}
            currency={currency}
            ready={exampleReady}
          />
        </div>
      ) : null}

      {step.id === "minimum" ? (
        <div className="set-flow-body">
          <div className="set-choices" role="group" aria-label="Minimum spend">
            <button
              type="button"
              className={`set-choice${minMode === "none" ? " is-active" : ""}`}
              aria-pressed={minMode === "none"}
              onClick={() => setMinMode("none")}
            >
              <span className="set-choice-title">No minimum</span>
              <span className="set-choice-note">Any basket can use it.</span>
            </button>
            <button
              type="button"
              className={`set-choice${minMode === "set" ? " is-active" : ""}`}
              aria-pressed={minMode === "set"}
              onClick={() => setMinMode("set")}
            >
              <span className="set-choice-title">A minimum spend</span>
              <span className="set-choice-note">Only baskets over a set amount.</span>
            </button>
          </div>

          {minMode === "set" ? (
            <FieldShell
              id={`${uid}-minimum`}
              label={`Minimum spend (${currency})`}
              hint="The basket has to reach this before the code works."
              error={errors.minSubtotalCents}
            >
              <div className="set-money">
                <span className="set-money-symbol" aria-hidden="true">
                  {symbol}
                </span>
                <input
                  id={`${uid}-minimum`}
                  className="input"
                  inputMode="decimal"
                  value={minimum}
                  onChange={(event) => setMinimum(event.target.value)}
                  aria-invalid={errors.minSubtotalCents ? true : undefined}
                  aria-describedby={errors.minSubtotalCents ? `${uid}-minimum-error` : undefined}
                />
              </div>
            </FieldShell>
          ) : null}

          <ShopperExample
            code={code.trim().toUpperCase()}
            basketCents={exampleBasket}
            offCents={exampleOff}
            currency={currency}
            ready={exampleReady}
            minimumCents={minMode === "set" && minimumCents !== null ? minimumCents : 0}
          />
        </div>
      ) : null}

      {step.id === "limit" ? (
        <div className="set-flow-body">
          <div className="set-choices" role="group" aria-label="Usage limit">
            <button
              type="button"
              className={`set-choice${limitMode === "none" ? " is-active" : ""}`}
              aria-pressed={limitMode === "none"}
              onClick={() => setLimitMode("none")}
            >
              <span className="set-choice-title">No limit</span>
              <span className="set-choice-note">Keeps working until you pause it.</span>
            </button>
            <button
              type="button"
              className={`set-choice${limitMode === "set" ? " is-active" : ""}`}
              aria-pressed={limitMode === "set"}
              onClick={() => setLimitMode("set")}
            >
              <span className="set-choice-title">Limit the uses</span>
              <span className="set-choice-note">Stops once it has been redeemed.</span>
            </button>
          </div>

          {limitMode === "set" ? (
            <FieldShell
              id={`${uid}-limit`}
              label="Number of uses"
              hint="Counts every redemption, whoever makes it."
              error={errors.maxUses}
            >
              <input
                id={`${uid}-limit`}
                className="input"
                inputMode="numeric"
                value={limit}
                maxLength={6}
                onChange={(event) => setLimit(event.target.value.replace(/[^\d]/g, ""))}
                aria-invalid={errors.maxUses ? true : undefined}
                aria-describedby={errors.maxUses ? `${uid}-limit-error` : undefined}
              />
            </FieldShell>
          ) : null}
        </div>
      ) : null}

      {step.id === "expiry" ? (
        <div className="set-flow-body">
          <div className="set-choices" role="group" aria-label="Expiry">
            <button
              type="button"
              className={`set-choice${expiryMode === "none" ? " is-active" : ""}`}
              aria-pressed={expiryMode === "none"}
              onClick={() => setExpiryMode("none")}
            >
              <span className="set-choice-title">No expiry</span>
              <span className="set-choice-note">Runs until you pause or delete it.</span>
            </button>
            <button
              type="button"
              className={`set-choice${expiryMode === "set" ? " is-active" : ""}`}
              aria-pressed={expiryMode === "set"}
              onClick={() => setExpiryMode("set")}
            >
              <span className="set-choice-title">Expires on a date</span>
              <span className="set-choice-note">Stops itself after that day.</span>
            </button>
          </div>

          {expiryMode === "set" ? (
            <FieldShell
              id={`${uid}-expiry`}
              label="Last day it works"
              hint="It stops at the end of this day."
              error={errors.expiresAt}
            >
              <input
                id={`${uid}-expiry`}
                className="input"
                type="date"
                value={expiry}
                min={tomorrowDate()}
                onChange={(event) => setExpiry(event.target.value)}
                aria-invalid={errors.expiresAt ? true : undefined}
                aria-describedby={errors.expiresAt ? `${uid}-expiry-error` : undefined}
              />
            </FieldShell>
          ) : null}
        </div>
      ) : null}

      {step.id === "review" ? (
        <div className="set-flow-body">
          <dl className="wiz-facts">
            <div className="wiz-fact">
              <dt>Code</dt>
              <dd>
                <span className="wiz-fact-value wiz-mono">{code.trim().toUpperCase()}</span>
              </dd>
            </div>
            <div className="wiz-fact">
              <dt>Takes off</dt>
              <dd>
                <span className="wiz-fact-value">
                  {type === "percent"
                    ? discountValueLabel("percent", percentValue, currency)
                    : discountValueLabel("fixed", amountCents ?? 0, currency)}
                </span>
              </dd>
            </div>
            <div className="wiz-fact">
              <dt>Minimum</dt>
              <dd>
                <span className="wiz-fact-value">
                  {minMode === "set" && minimumCents !== null
                    ? formatMoneyIn(minimumCents, currency)
                    : "No minimum"}
                </span>
              </dd>
            </div>
            <div className="wiz-fact">
              <dt>Uses</dt>
              <dd>
                <span className="wiz-fact-value">
                  {limitMode === "set" ? `${limit.trim() || "0"} in total` : "No limit"}
                </span>
              </dd>
            </div>
            <div className="wiz-fact">
              <dt>Expiry</dt>
              <dd>
                <span className="wiz-fact-value">
                  {expiryMode === "set" && expiry ? formatDate(`${expiry}T00:00:00.000Z`) : "No expiry"}
                </span>
              </dd>
            </div>
          </dl>

          <ShopperExample
            code={code.trim().toUpperCase()}
            basketCents={exampleBasket}
            offCents={exampleOff}
            currency={currency}
            ready={exampleReady}
            minimumCents={minMode === "set" && minimumCents !== null ? minimumCents : 0}
          />
        </div>
      ) : null}

      <div className="set-flow-actions">
        {step.id === "review" ? (
          <button type="button" className="btn btn-solid" onClick={() => void create()} disabled={busy}>
            {busy ? "Creating…" : "Create code"}
          </button>
        ) : (
          <button type="button" className="btn btn-solid" onClick={next}>
            Continue
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>

      {stepIndex > 0 ? (
        <button type="button" className="wiz-back" onClick={back} disabled={busy}>
          Back a step
        </button>
      ) : null}
    </section>
  );
}

function ShopperExample({
  code,
  basketCents,
  offCents,
  currency,
  ready,
  minimumCents = 0,
}: {
  code: string;
  basketCents: number;
  offCents: number;
  currency: string;
  ready: boolean;
  minimumCents?: number;
}) {
  const off = Math.min(offCents, basketCents);
  return (
    <div className="set-example">
      <p className="set-example-title">What a shopper sees</p>
      <p className="set-example-line">
        {ready ? (
          <>
            A {formatMoneyIn(basketCents, currency)} basket with <strong>{code || "this code"}</strong> pays{" "}
            <strong>{formatMoneyIn(basketCents - off, currency)}</strong> — {formatMoneyIn(off, currency)} off.
          </>
        ) : (
          "Enter the discount and the basket example appears here."
        )}
      </p>
      {ready && minimumCents > 0 ? (
        <p className="set-example-note">
          That basket is exactly your {formatMoneyIn(minimumCents, currency)} minimum, so the code just works.
        </p>
      ) : null}
    </div>
  );
}
