import { useEffect, useRef, useState } from "react";
import { BASE_PATH, Link, useSearchParams } from "../router";
import { addMerchantListing, getMerchantDashboard, getMerchantToken, getStoreProfile } from "../lib/api";
import { useAsyncData } from "../lib/use-async-data";
import { money } from "../lib/format";
import { Skeleton } from "../components/ui";
import type { MerchantCatalogueItem } from "../lib/types";

/**
 * The first-store wizard a merchant lands on straight after paying the licence.
 *
 * One decision per screen, defaults already chosen, and a "skip for now" on every
 * optional step, so the whole thing can be finished in five taps or abandoned at any
 * point without breaking anything. Nothing here creates a shop or a theme: it works on
 * the shop the merchant already owns, addressed by `?store=<slug>`, and every step
 * degrades to a readable message when its data is missing.
 */

const STEPS = [
  { id: "live", label: "Your shop is live" },
  { id: "details", label: "Address and name" },
  { id: "look", label: "The look" },
  { id: "items", label: "First items" },
  { id: "finish", label: "Finish" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

export function WelcomePage() {
  const params = useSearchParams();
  const slug = (params.get("store") ?? "").trim().toLowerCase();
  const [step, setStep] = useState<StepId>("live");
  const [theme, setTheme] = useState<ThemeId>("crimson");
  const [added, setAdded] = useState<{ id: number; title: string }[]>([]);
  const [announce, setAnnounce] = useState("");
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const shellRef = useRef<HTMLElement | null>(null);
  const firstStep = useRef(true);

  const profile = useAsyncData(
    (signal) => (slug ? getStoreProfile(slug, signal) : Promise.reject(new Error("No shop specified."))),
    [slug],
  );

  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
    // Keep the progress indicator on screen with the new heading, clear of the sticky header.
    const shell = shellRef.current;
    if (shell) {
      const header = document.querySelector<HTMLElement>(".site-header");
      const offset = (header?.getBoundingClientRect().height ?? 0) + 12;
      window.scrollTo({ top: shell.getBoundingClientRect().top + window.scrollY - offset, behavior: "auto" });
    }
  }, [step]);

  const index = STEPS.findIndex((entry) => entry.id === step);
  const current = STEPS[index] ?? STEPS[0];

  function goTo(next: StepId, message = "") {
    setAnnounce(message);
    setStep(next);
  }

  function next() {
    const target = STEPS[index + 1];
    if (target) goTo(target.id, `Step ${index + 2} of ${STEPS.length}: ${target.label}.`);
  }

  const shopName = profile.data?.name ?? null;
  const shopCode = profile.data?.code ?? null;
  const shopHref = slug ? `${BASE_PATH}/?store=${encodeURIComponent(slug)}` : "";
  const shopUrl =
    typeof window !== "undefined" && slug
      ? `${window.location.origin}${BASE_PATH}/?store=${encodeURIComponent(slug)}`
      : "";

  if (!slug) {
    return (
      <div className="page welcome-page">
        <section className="shell welcome-shell">
          <p className="eyebrow">First shop setup</p>
          <h1 className="welcome-title">We need your shop link.</h1>
          <p className="welcome-lede">
            This page opens from the link at the end of your purchase. Open your workshop and your shop is waiting
            there.
          </p>
          <div className="wiz-choices">
            <Link to="/merchant" className="btn btn-solid btn-lg">
              Open your workshop
            </Link>
            <Link to="/sell" className="btn btn-quiet btn-lg">
              Open a shop instead
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const heading: Record<StepId, string> = {
    live: shopName ? `You're in, ${shopName}.` : "Your shop is live.",
    details: "Is this right?",
    look: "Pick a look.",
    items: "Start with something on the shelf.",
    finish: "Use this shop, or start from scratch?",
  };

  const lede: Record<StepId, string> = {
    live: "Licence paid. Your shop has an address and a code, and nothing else is required today.",
    details: "We filled these from your shop. One tap confirms them — nothing here needs typing.",
    look: "Three ready-made looks. Pick one to see it, and change it whenever you like later.",
    items: "A few pieces from the catalogue, priced already. Add one in a tap, or skip and choose later.",
    finish: "That's the whole setup. One last choice, and you're done either way.",
  };

  return (
    <div className="page welcome-page">
      <section className="shell welcome-shell" aria-labelledby="wiz-title" ref={shellRef}>
        <div className="wiz-progress">
          <p className="wiz-progress-text">
            Step {index + 1} of {STEPS.length} — {current?.label}
          </p>
          <ol className="wiz-progress-track" aria-hidden="true">
            {STEPS.map((entry, i) => (
              <li
                key={entry.id}
                className={`wiz-progress-dot${i < index ? " is-done" : ""}${i === index ? " is-now" : ""}`}
              >
                {i + 1}
              </li>
            ))}
          </ol>
        </div>

        <p className="eyebrow">First shop setup</p>
        <h1 className="welcome-title wiz-title" id="wiz-title" ref={headingRef} tabIndex={-1}>
          {heading[step]}
        </h1>
        <p className="welcome-lede">{lede[step]}</p>

        {step === "live" ? (
          <section className="welcome-card wiz-card" aria-label="Your shop">
            <dl className="wiz-facts">
              <div className="wiz-fact">
                <dt>Shop</dt>
                <dd>
                  {profile.status === "loading" && !profile.data ? (
                    <Skeleton className="skeleton-line" />
                  ) : (
                    <>
                      <span className="wiz-fact-value">{shopName ?? "Your shop"}</span>
                      {shopName ? <CopyButton label="Copy shop name" value={shopName} /> : null}
                    </>
                  )}
                </dd>
              </div>
              <div className="wiz-fact">
                <dt>Address</dt>
                <dd>
                  <span className="wiz-fact-value wiz-mono">{shopHref}</span>
                  <CopyButton label="Copy shop address" value={shopUrl} />
                </dd>
              </div>
              <div className="wiz-fact">
                <dt>Shop code</dt>
                <dd>
                  {shopCode ? (
                    <>
                      <span className="wiz-fact-value wiz-mono">{shopCode}</span>
                      <CopyButton label="Copy shop code" value={shopCode} />
                    </>
                  ) : (
                    <span className="wiz-fact-note">
                      {profile.status === "loading"
                        ? "Loading your code…"
                        : "Your code arrives with the shop; it's also in your workshop."}
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            {profile.status === "error" ? (
              <p className="wiz-inline-note">
                We couldn't load the shop details from this link, but the address above is yours and works. You can
                carry on.
              </p>
            ) : null}

            <div className="wiz-actions">
              <button type="button" className="btn btn-solid btn-lg wiz-primary" onClick={next}>
                Continue
              </button>
              <Link to="/merchant" className="btn btn-quiet">
                Open your workshop
              </Link>
            </div>
          </section>
        ) : null}

        {step === "details" ? (
          <section className="welcome-card wiz-card" aria-label="Address and name check">
            <dl className="wiz-facts">
              <div className="wiz-fact">
                <dt>Shop name</dt>
                <dd>
                  {profile.status === "loading" && !profile.data ? (
                    <Skeleton className="skeleton-line" />
                  ) : (
                    <span className="wiz-fact-value">{shopName ?? "Your shop"}</span>
                  )}
                </dd>
              </div>
              <div className="wiz-fact">
                <dt>Address</dt>
                <dd>
                  <span className="wiz-fact-value wiz-mono">{shopHref}</span>
                  <CopyButton label="Copy shop address" value={shopUrl} />
                </dd>
              </div>
              <div className="wiz-fact">
                <dt>Shop code</dt>
                <dd>
                  <span className="wiz-fact-value wiz-mono">{shopCode ?? "—"}</span>
                  {shopCode ? <CopyButton label="Copy shop code" value={shopCode} /> : null}
                </dd>
              </div>
            </dl>
            <p className="wiz-inline-note">
              Renaming a shop isn't available on this page yet, so treat this as a check rather than a form. Your
              name and address are exactly as you set them up.
            </p>
            <div className="wiz-actions">
              <button
                type="button"
                className="btn btn-solid btn-lg wiz-primary"
                onClick={() => goTo("look", "Address confirmed. Step 3 of 5: the look.")}
              >
                Looks right — continue
              </button>
              <button type="button" className="btn btn-quiet" onClick={next}>
                Skip for now
              </button>
            </div>
          </section>
        ) : null}

        {step === "look" ? (
          <section className="welcome-card wiz-card" aria-label="Choose a look">
            <div className="wiz-themes" role="group" aria-label="Preset looks">
              {THEMES.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`wiz-theme${theme === option.id ? " is-active" : ""}`}
                  aria-pressed={theme === option.id}
                  onClick={() => {
                    setTheme(option.id);
                    setAnnounce(`${option.name} previewed. Nothing is saved yet.`);
                  }}
                >
                  <span className="wiz-theme-swatch" style={{ background: option.accent }} aria-hidden="true" />
                  <span className="wiz-theme-name">{option.name}</span>
                  <span className="wiz-theme-note">{option.note}</span>
                </button>
              ))}
            </div>

            <ThemePreview theme={theme} name={shopName} />

            <p className="wiz-inline-note">
              This is a preview only. Nothing is saved and nothing changes in your shop yet — the current colours
              stay until looks can be saved.
            </p>

            <div className="wiz-actions">
              <button
                type="button"
                className="btn btn-solid btn-lg wiz-primary"
                onClick={() => goTo("items", "Look previewed. Step 4 of 5: first items.")}
              >
                Continue
              </button>
              <button type="button" className="btn btn-quiet" onClick={next}>
                Skip for now
              </button>
            </div>
          </section>
        ) : null}

        {step === "items" ? (
          <FirstItems
            added={added}
            onAdded={(item) => {
              setAdded((current) => [...current, { id: item.id, title: item.title }]);
              setAnnounce(`${item.title} is on your shelf at ${money(item.masterPriceCents)}.`);
            }}
            onContinue={() => goTo("finish", "Step 5 of 5: finish.")}
            onSkip={next}
          />
        ) : null}

        {step === "finish" ? (
          <section className="welcome-card wiz-card" aria-label="Finish setup">
            <p className="wiz-summary">
              {added.length
                ? `${added.length} ${added.length === 1 ? "piece is" : "pieces are"} on your shelf.`
                : "Your shelf is empty for now — you can add pieces from the workshop any time."}
            </p>
            <div className="wiz-choices">
              <a href={shopHref} className="wiz-choice">
                <span className="wiz-choice-title">Use this shop</span>
                <span className="wiz-choice-note">Open {shopHref} and start sharing it.</span>
              </a>
              <Link to="/merchant?setup=new" className="wiz-choice">
                <span className="wiz-choice-title">Start from scratch</span>
                <span className="wiz-choice-note">Open the workshop with a clean slate and build it again.</span>
              </Link>
            </div>
          </section>
        ) : null}

        {index > 0 ? (
          <button
            type="button"
            className="wiz-back"
            onClick={() => {
              const previous = STEPS[index - 1];
              if (previous) goTo(previous.id, `Back to step ${index}: ${previous.label}.`);
            }}
          >
            Back a step
          </button>
        ) : null}

        <div className="wiz-status" role="status" aria-live="polite">
          {announce}
        </div>
      </section>
    </div>
  );
}

/* --------------------------------------------------------------- first items */

type CatalogueState = {
  status: "idle" | "loading" | "ready" | "error";
  items: MerchantCatalogueItem[];
  message: string;
};

function FirstItems({
  added,
  onAdded,
  onContinue,
  onSkip,
}: {
  added: { id: number; title: string }[];
  onAdded: (item: MerchantCatalogueItem) => void;
  onContinue: () => void;
  onSkip: () => void;
}) {
  const [state, setState] = useState<CatalogueState>({ status: "idle", items: [], message: "" });
  const [adding, setAdding] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = getMerchantToken();
    if (!token) {
      setState({
        status: "error",
        items: [],
        message: "We can't see your catalogue from this link. Skip for now and add pieces from your workshop.",
      });
      return;
    }
    let cancelled = false;
    setState({ status: "loading", items: [], message: "" });
    getMerchantDashboard(token)
      .then((dashboard) => {
        if (cancelled) return;
        const suggestions = dashboard.catalogue.filter((item) => !item.listing).slice(0, 4);
        setState({
          status: "ready",
          items: suggestions,
          message: suggestions.length
            ? ""
            : "Everything in the catalogue is already on your shelf. Nothing left to suggest.",
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState({
          status: "error",
          items: [],
          message: "We couldn't load your catalogue just now. You can add pieces from your workshop instead.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function add(item: MerchantCatalogueItem) {
    const token = getMerchantToken();
    if (!token) {
      setError("Open your workshop to add pieces.");
      return;
    }
    setAdding(item.id);
    setError("");
    try {
      await addMerchantListing(token, item.id, item.masterPriceCents);
      onAdded(item);
    } catch {
      setError(`We couldn't add ${item.title}. Try again, or add it later from your workshop.`);
    } finally {
      setAdding(null);
    }
  }

  const already = new Set(added.map((entry) => entry.id));

  return (
    <section className="welcome-card wiz-card" aria-label="Suggested first items">
      {state.status === "idle" || state.status === "loading" ? (
        <div className="wiz-items">
          <Skeleton className="skeleton-line" />
          <Skeleton className="skeleton-line" />
        </div>
      ) : null}

      {state.status === "error" ? <p className="wiz-inline-note">{state.message}</p> : null}

      {state.status === "ready" && state.items.length === 0 ? (
        <p className="wiz-inline-note">{state.message}</p>
      ) : null}

      {state.status === "ready" && state.items.length > 0 ? (
        <ul className="wiz-items">
          {state.items.map((item) => {
            const onShelf = already.has(item.id);
            return (
              <li key={item.id} className="wiz-item">
                <div className="wiz-item-copy">
                  <span className="wiz-item-title">{item.title}</span>
                  <span className="wiz-item-meta">
                    {item.category} · suggested {money(item.masterPriceCents)}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-solid btn-sm"
                  disabled={onShelf || adding === item.id}
                  onClick={() => void add(item)}
                >
                  {onShelf ? "On your shelf" : adding === item.id ? "Adding…" : "Add"}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="wiz-actions">
        <button type="button" className="btn btn-solid btn-lg wiz-primary" onClick={onContinue}>
          Continue
        </button>
        <button type="button" className="btn btn-quiet" onClick={onSkip}>
          Skip for now
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- themes */

type ThemeId = "crimson" | "bone" | "midnight";

const THEMES: {
  id: ThemeId;
  name: string;
  note: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  border: string;
}[] = [
  {
    id: "crimson",
    name: "Dark crimson",
    note: "The house look. Near-black with a red edge.",
    bg: "#0b0b0e",
    surface: "#18181e",
    text: "#f6f4f0",
    muted: "#a6a29b",
    accent: "#e11d2a",
    border: "#26262d",
  },
  {
    id: "bone",
    name: "Bone",
    note: "Warm paper. Quiet, printed, unhurried.",
    bg: "#efe9de",
    surface: "#f8f4ec",
    text: "#211d18",
    muted: "#6a6258",
    accent: "#8c1c22",
    border: "#d6cdbd",
  },
  {
    id: "midnight",
    name: "Midnight",
    note: "Deep blue. Calm and cold and clean.",
    bg: "#0a1020",
    surface: "#131c33",
    text: "#e8eefb",
    muted: "#9aa6c0",
    accent: "#5b8cff",
    border: "#1f2a45",
  },
];

function ThemePreview({ theme, name }: { theme: ThemeId; name: string | null }) {
  const option = THEMES.find((entry) => entry.id === theme) ?? THEMES[0]!;
  return (
    <div
      className="wiz-theme-preview"
      style={{ background: option.bg, color: option.text, borderColor: option.border }}
    >
      <p className="wiz-preview-name">{name ?? "Your shop"}</p>
      <p className="wiz-preview-note" style={{ color: option.muted }}>
        {option.name} — colour preview only
      </p>
      <div className="wiz-preview-swatches" aria-hidden="true">
        <span style={{ background: option.surface, borderColor: option.border }} />
        <span style={{ background: option.accent, borderColor: option.accent }} />
        <span style={{ background: option.text, borderColor: option.text }} />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- copy */

function CopyButton({ label, value }: { label: string; value: string }) {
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
