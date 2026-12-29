import { useCallback, useEffect, useId, useRef, useState } from "react";
import { askAssistant, errorMessage } from "../lib/api";
import { money } from "../lib/format";
import type {
  AssistantAction,
  AssistantHandoff,
  AssistantHistoryMessage,
  AssistantProduct,
} from "../lib/types";
import { Link } from "../router";
import { Stars } from "./ui";

/* ------------------------------------------------------------------ constants */

const STORE_KEY = "dos_assistant_v2";
const PANEL_ID = "asst-panel";
const MAX_TURNS = 40;
const MAX_CHARS = 400;
const COUNTER_FROM = 340;
const COMPOSER_MAX_HEIGHT = 132;
const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const THINKING_LINES = ["Checking the catalogue…", "Looking that up…", "Putting that together…"];

const STARTERS: { label: string; description: string; message: string }[] = [
  {
    label: "Find a gift",
    description: "Tell me what you're after and I'll search the catalogue.",
    message: "I'm looking for a gift under $50.",
  },
  {
    label: "Shipping & returns",
    description: "Delivery times, free shipping threshold, returns.",
    message: "What are your shipping and returns policies?",
  },
  {
    label: "Track an order",
    description: "Look up an order by its number.",
    message: "I'd like to check on an order.",
  },
  {
    label: "What's popular",
    description: "Top-rated pieces from the shop right now.",
    message: "What are your most popular products?",
  },
];

const WELCOME =
  "Hi — I'm the shopping assistant for this shop. I can find products, check stock and prices, explain shipping and returns, and look up an order. What are you after?";

/* ---------------------------------------------------------------------- types */

type UserTurn = { id: string; role: "user"; text: string; at: number };
type BotTurn = {
  id: string;
  role: "assistant";
  text: string;
  at: number;
  products: AssistantProduct[];
  suggestions: string[];
  actions: AssistantAction[];
  handoff: AssistantHandoff | null;
};
type Turn = UserTurn | BotTurn;

type Bootstrap = { turns: Turn[]; open: boolean; seen: boolean };

/* --------------------------------------------------------------- persistence */

function isTurn(value: unknown): value is Turn {
  if (!value || typeof value !== "object") return false;
  const turn = value as Record<string, unknown>;
  if (typeof turn.id !== "string" || typeof turn.text !== "string" || typeof turn.at !== "number") return false;
  return turn.role === "user" || turn.role === "assistant";
}

function readStored(): Bootstrap {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    if (!raw) return { turns: [], open: false, seen: false };
    const parsed = JSON.parse(raw) as Partial<Bootstrap> | null;
    if (!parsed || typeof parsed !== "object") return { turns: [], open: false, seen: false };
    const turns = Array.isArray(parsed.turns) ? parsed.turns.filter(isTurn).slice(-MAX_TURNS) : [];
    return { turns, open: parsed.open === true, seen: parsed.seen === true };
  } catch {
    return { turns: [], open: false, seen: false };
  }
}

/* ------------------------------------------------------------------- helpers */

const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });

function formatClock(at: number): string {
  return clock.format(new Date(at));
}

function motionAllowed(): boolean {
  try {
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return true;
  }
}

function normaliseActions(value: unknown): AssistantAction[] {
  if (!Array.isArray(value)) return [];
  const actions: AssistantAction[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const action = item as Record<string, unknown>;
    if (typeof action.label !== "string" || !action.label.trim()) continue;
    if (typeof action.value !== "string" || !action.value.trim()) continue;
    if (action.kind !== "prompt" && action.kind !== "link") continue;
    actions.push({ label: action.label.trim(), kind: action.kind, value: action.value.trim() });
  }
  return actions.slice(0, 3);
}

function normaliseStrings(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const list: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) list.push(item.trim());
  }
  return list.slice(0, limit);
}

function normaliseHandoff(value: unknown): AssistantHandoff | null {
  if (!value || typeof value !== "object") return null;
  const handoff = value as Record<string, unknown>;
  if (typeof handoff.email !== "string" || !handoff.email.includes("@")) return null;
  return {
    email: handoff.email.trim(),
    subject: typeof handoff.subject === "string" && handoff.subject.trim() ? handoff.subject.trim() : "Question from the shop",
  };
}

/* -------------------------------------------------------------------- icons */

function BagAvatar({ size = 30 }: { size?: number }) {
  return (
    <span className="asst-avatar" aria-hidden="true" style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" width={size * 0.6} height={size * 0.6} focusable="false">
        <path
          d="M7.4 11.2h17.2l1.1 13.1a2 2 0 0 1-2 2.2H8.3a2 2 0 0 1-2-2.2z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M12 12V9.4a4 4 0 0 1 8 0V12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M4 5.6h16v10.2H9.6L4 20.4z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M8.4 10.7h7.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">
      <path
        d="M19 12a7 7 0 1 1-2.4-5.3M19 4.5V9h-4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M12 19V5.5M6.2 11.3 12 5.5l5.8 5.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">
      <rect x="3" y="5.5" width="18" height="13" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false">
      <path
        d="M6 12h12M13 6.5 18.5 12 13 17.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* -------------------------------------------------------------- word reveal */

/** Ids that have already animated, so closing and reopening never replays them. */
const revealedTurns = new Set<string>();

function RevealText({ id, text }: { id: string; text: string }) {
  const [animate] = useState(() => !revealedTurns.has(id));
  useEffect(() => {
    revealedTurns.add(id);
  }, [id]);

  if (!animate) return <p className="asst-text">{text}</p>;

  const parts = text.split(/(\s+)/);
  const words = parts.filter((part) => part.trim().length > 0).length;
  const step = words > 1 ? Math.min(24, Math.round(420 / (words - 1))) : 0;
  let wordIndex = -1;

  return (
    <p className="asst-text">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {parts.map((part, index) => {
          if (!part.trim()) return part;
          wordIndex += 1;
          return (
            <span key={index} className="asst-word" style={{ animationDelay: `${wordIndex * step}ms` }}>
              {part}
            </span>
          );
        })}
      </span>
    </p>
  );
}

/* ------------------------------------------------------------- product cards */

function ProductResults({ products, onNavigate }: { products: AssistantProduct[]; onNavigate: () => void }) {
  const shown = products.slice(0, 3);
  return (
    <ul className="asst-products" aria-label={shown.length === 1 ? "Product result" : "Product results"}>
      {shown.map((product) => {
        const soldOut = !(product.inventory > 0);
        const compare =
          typeof product.compareAtCents === "number" && product.compareAtCents > product.priceCents
            ? product.compareAtCents
            : null;
        return (
          <li key={product.id}>
            <Link
              to={`/products/${product.slug}`}
              className={`asst-product${soldOut ? " is-out" : ""}`}
              onClick={onNavigate}
            >
              <span className="asst-product-media">
                <img src={product.hero} alt="" width={140} height={175} loading="lazy" decoding="async" />
              </span>
              <span className="asst-product-body">
                <span className="asst-product-title">{product.title}</span>
                <span className="asst-product-price">
                  <span className="asst-product-now">{money(product.priceCents)}</span>
                  {compare !== null ? <s className="asst-product-was">{money(compare)}</s> : null}
                  {compare !== null ? <span className="sr-only">, reduced from {money(compare)}</span> : null}
                </span>
                {product.rating > 0 ? (
                  <span className="asst-product-rating">
                    <Stars rating={product.rating} size={11} />
                    <span className="asst-product-reviews">{product.reviews.toLocaleString("en-US")}</span>
                  </span>
                ) : null}
                {soldOut ? (
                  <span className="asst-product-state asst-product-out">Sold out</span>
                ) : (
                  <span className="asst-product-state asst-product-view">
                    View <ArrowIcon />
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------- handoff */

function Handoff({ handoff }: { handoff: AssistantHandoff }) {
  const href = `mailto:${handoff.email}?subject=${encodeURIComponent(handoff.subject)}`;
  return (
    <a className="asst-handoff" href={href}>
      <span className="asst-handoff-icon">
        <MailIcon />
      </span>
      <span className="asst-handoff-text">
        <span className="asst-handoff-title">Email support</span>
        <span className="asst-handoff-sub">{handoff.email}</span>
      </span>
      <ArrowIcon />
    </a>
  );
}

/* --------------------------------------------------------------- follow-ups */

function FollowUps({
  actions,
  suggestions,
  disabled,
  onPrompt,
  onNavigate,
}: {
  actions: AssistantAction[];
  suggestions: string[];
  disabled: boolean;
  onPrompt: (text: string) => void;
  onNavigate: () => void;
}) {
  if (actions.length === 0 && suggestions.length === 0) return null;
  return (
    <div className="asst-chips">
      {actions.map((action, index) =>
        action.kind === "link" ? (
          <Link
            key={`a-${index}-${action.value}`}
            to={action.value}
            className="asst-chip asst-chip-link"
            onClick={onNavigate}
          >
            {action.label}
            <ArrowIcon />
          </Link>
        ) : (
          <button
            key={`a-${index}-${action.label}`}
            type="button"
            className="asst-chip asst-chip-action"
            onClick={() => onPrompt(action.value)}
            disabled={disabled}
          >
            {action.label}
          </button>
        ),
      )}
      {suggestions.map((suggestion) => (
        <button
          key={`s-${suggestion}`}
          type="button"
          className="asst-chip"
          onClick={() => onPrompt(suggestion)}
          disabled={disabled}
        >
          {suggestion}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- welcome UI */

function Welcome({ disabled, onPrompt }: { disabled: boolean; onPrompt: (text: string) => void }) {
  return (
    <div className="asst-welcome">
      <div className="asst-row asst-row-bot">
        <BagAvatar size={30} />
        <div className="asst-bubble asst-bubble-welcome">
          <p className="asst-text">{WELCOME}</p>
        </div>
      </div>
      <ul className="asst-starters" aria-label="Suggested questions">
        {STARTERS.map((starter) => (
          <li key={starter.message}>
            <button
              type="button"
              className="asst-starter"
              onClick={() => onPrompt(starter.message)}
              disabled={disabled}
            >
              <span className="asst-starter-label">{starter.label}</span>
              <span className="asst-starter-desc">{starter.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ thinking */

function Thinking() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % THINKING_LINES.length);
    }, 2300);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="asst-row asst-row-bot">
      <BagAvatar size={30} />
      <div className="asst-thinking" role="status">
        <span className="asst-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className="asst-thinking-text">{THINKING_LINES[index]}</span>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- assistant */

export function Assistant() {
  const [boot] = useState<Bootstrap>(readStored);
  const [open, setOpen] = useState(boot.open);
  const [seen, setSeen] = useState(boot.seen);
  const [turns, setTurns] = useState<Turn[]>(boot.turns);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string | null>(null);
  const [isSheet, setIsSheet] = useState(() => {
    try {
      return window.matchMedia("(max-width: 639px)").matches;
    } catch {
      return false;
    }
  });

  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const turnsRef = useRef(turns);
  const pendingRef = useRef(false);
  const generationRef = useRef(0);
  const seqRef = useRef(0);
  const titleId = useId();
  const inputId = useId();
  const hintId = useId();

  const nextId = useCallback(() => {
    seqRef.current += 1;
    return `t${Date.now().toString(36)}-${seqRef.current}`;
  }, []);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  /** Persist transcript and layout state; storage can be blocked, so never trust it. */
  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        STORE_KEY,
        JSON.stringify({ open, seen, turns: turns.slice(-MAX_TURNS) }),
      );
    } catch {
      /* Private mode or a full quota — the conversation still works in memory. */
    }
  }, [open, seen, turns]);

  useEffect(() => {
    try {
      const query = window.matchMedia("(max-width: 639px)");
      const onChange = () => setIsSheet(query.matches);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    } catch {
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (open) setSeen(true);
  }, [open]);

  /* --------------------------------------------------------------- messaging */

  const send = useCallback(
    async (raw: string, options: { echo?: boolean } = {}) => {
      const message = raw.trim().slice(0, MAX_CHARS);
      if (!message || pendingRef.current) return;
      const echo = options.echo !== false;
      const generation = generationRef.current;
      const history: AssistantHistoryMessage[] = turnsRef.current.map((turn) => ({
        role: turn.role,
        text: turn.text,
      }));

      pendingRef.current = true;
      setPending(true);
      setError(null);
      setLastQuery(message);

      const sentDraft = draft;
      if (echo) {
        const userTurn: UserTurn = { id: nextId(), role: "user", text: message, at: Date.now() };
        setTurns((previous) => [...previous, userTurn].slice(-MAX_TURNS));
      }

      // Clear the composer only if it still holds the message we just sent; a chip
      // tapped mid-draft leaves that draft untouched.
      setDraft((current) => (current.trim() === message ? "" : current));

      try {
        const response = await askAssistant(message, { history });
        if (generation !== generationRef.current) return;
        const reply =
          typeof response.reply === "string" && response.reply.trim()
            ? response.reply
            : "I couldn't find an answer to that. Try asking about a product, an order, shipping or returns.";
        const botTurn: BotTurn = {
          id: nextId(),
          role: "assistant",
          text: reply,
          at: Date.now(),
          products: Array.isArray(response.products) ? response.products.slice(0, 3) : [],
          suggestions: normaliseStrings(response.suggestions, 4),
          actions: normaliseActions(response.actions),
          handoff: normaliseHandoff(response.handoff),
        };
        setTurns((previous) => [...previous, botTurn].slice(-MAX_TURNS));
      } catch (caught) {
        if (generation !== generationRef.current) return;
        setError(errorMessage(caught));
        // Put the message back if the composer is still empty, so nothing typed is lost.
        setDraft((current) => (current.trim() ? current : sentDraft));
      } finally {
        if (generation === generationRef.current) {
          pendingRef.current = false;
          setPending(false);
        }
      }
    },
    [draft, nextId],
  );

  const sendPrompt = useCallback((text: string) => void send(text), [send]);

  const retry = useCallback(() => {
    if (!lastQuery) return;
    void send(lastQuery, { echo: false });
  }, [lastQuery, send]);

  /* ---------------------------------------------------------------- panel UI */

  const closePanel = useCallback(() => {
    setOpen(false);
    launcherRef.current?.focus();
  }, []);

  const resetChat = useCallback(() => {
    generationRef.current += 1;
    pendingRef.current = false;
    setPending(false);
    setTurns([]);
    setError(null);
    setDraft("");
    setLastQuery(null);
    inputRef.current?.focus();
  }, []);

  const toggle = useCallback(() => {
    if (open) closePanel();
    else setOpen(true);
  }, [open, closePanel]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    const node = logRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: motionAllowed() ? "smooth" : "auto" });
  }, [turns, pending, error, open]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const height = Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT);
    el.style.height = `${height}px`;
    el.style.overflowY = el.scrollHeight > COMPOSER_MAX_HEIGHT ? "auto" : "hidden";
  }, [draft, open]);

  /* Escape to close, Tab trap inside the mobile sheet. */
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        launcherRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !isSheet) return;
      const root = panelRef.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || !(active instanceof Node) || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, isSheet]);

  /* Keep the page still behind the full-screen sheet. */
  useEffect(() => {
    if (!open || !isSheet) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, isSheet]);

  /* Slash opens the assistant, matching the hint on the launcher. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "/") return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        if (target.isContentEditable) return;
        if (/^(input|textarea|select)$/i.test(target.tagName)) return;
      }
      event.preventDefault();
      setOpen(true);
      window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const canSend = !pending && draft.trim().length > 0;

  return (
    <div className={`asst${open ? " is-open" : ""}`}>
      {open ? (
        <div
          className="asst-panel"
          id={PANEL_ID}
          ref={panelRef}
          role="dialog"
          aria-modal={isSheet}
          aria-labelledby={titleId}
        >
          <header className="asst-head">
            <BagAvatar size={34} />
            <div className="asst-head-text">
              <p className="asst-title" id={titleId}>
                Shop assistant
              </p>
              <p className="asst-sub">
                Answers from the live catalogue
                <span className="asst-status" aria-hidden="true" />
                <span className="sr-only"> — ready to help</span>
              </p>
            </div>
            <div className="asst-head-actions">
              <button type="button" className="asst-iconbtn asst-newchat" onClick={resetChat}>
                <RefreshIcon />
                <span>New chat</span>
              </button>
              <button type="button" className="asst-iconbtn" aria-label="Close assistant" onClick={closePanel}>
                <CloseIcon />
              </button>
            </div>
          </header>

          <div
            className="asst-log"
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label="Conversation"
          >
            {turns.length === 0 ? <Welcome disabled={pending} onPrompt={sendPrompt} /> : null}

            {turns.map((turn) =>
              turn.role === "user" ? (
                <div className="asst-row asst-row-user" key={turn.id}>
                  <div className="asst-bubble asst-bubble-user">
                    <p className="asst-text">{turn.text}</p>
                    <time className="asst-time" dateTime={new Date(turn.at).toISOString()}>
                      {formatClock(turn.at)}
                    </time>
                  </div>
                </div>
              ) : (
                <div className="asst-row asst-row-bot" key={turn.id}>
                  <BagAvatar size={30} />
                  <div className="asst-stack">
                    <div className="asst-bubble">
                      <RevealText id={turn.id} text={turn.text} />
                      <time className="asst-time" dateTime={new Date(turn.at).toISOString()}>
                        {formatClock(turn.at)}
                      </time>
                    </div>
                    {turn.products.length > 0 ? (
                      <ProductResults products={turn.products} onNavigate={closePanel} />
                    ) : null}
                    {turn.handoff ? <Handoff handoff={turn.handoff} /> : null}
                    <FollowUps
                      actions={turn.actions}
                      suggestions={turn.suggestions}
                      disabled={pending}
                      onPrompt={sendPrompt}
                      onNavigate={closePanel}
                    />
                  </div>
                </div>
              ),
            )}

            {pending ? <Thinking /> : null}
          </div>

          <div className="asst-compose">
            {error ? (
              <div className="asst-error" role="alert">
                <p className="asst-error-text">{error}</p>
                {lastQuery ? (
                  <button type="button" className="asst-retry" onClick={retry}>
                    Try again
                  </button>
                ) : null}
              </div>
            ) : null}

            <form
              className="asst-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (canSend) void send(draft);
              }}
            >
              <div className="asst-field">
                <label className="sr-only" htmlFor={inputId}>
                  Message the shop assistant
                </label>
                <textarea
                  id={inputId}
                  ref={inputRef}
                  className="asst-input"
                  rows={1}
                  value={draft}
                  maxLength={MAX_CHARS}
                  placeholder="Ask about a product, an order…"
                  autoComplete="off"
                  aria-describedby={hintId}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    if (canSend) void send(draft);
                  }}
                />
                {draft.length >= COUNTER_FROM ? (
                  <span className="asst-count" aria-hidden="true">
                    {draft.length}/{MAX_CHARS}
                  </span>
                ) : null}
              </div>
              <button type="submit" className="asst-send" disabled={!canSend} aria-label="Send message">
                <SendIcon />
              </button>
            </form>
            <p className="asst-hint" id={hintId}>
              Enter to send · Shift + Enter for a new line
            </p>
          </div>
        </div>
      ) : null}

      <button
        ref={launcherRef}
        type="button"
        className={`asst-launcher${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-controls={PANEL_ID}
        aria-keyshortcuts="/"
        title="Shop assistant — press / to open"
        onClick={toggle}
      >
        <span className="asst-launcher-icon">
          <ChatIcon />
        </span>
        <span className="asst-launcher-label">Shop assistant</span>
        <kbd className="asst-kbd" aria-hidden="true">
          /
        </kbd>
        {!seen ? <span className="asst-flag" aria-hidden="true" /> : null}
        <span className="sr-only">{seen ? "" : "New greeting waiting. "}</span>
      </button>
    </div>
  );
}
