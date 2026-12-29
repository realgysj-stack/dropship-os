import { useCallback, useEffect, useId, useRef, useState } from "react";
import { askAssistant, errorMessage } from "../lib/api";
import { money } from "../lib/format";
import type { AssistantProduct } from "../lib/types";
import { Link } from "../router";

type Turn =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; text: string; products: AssistantProduct[]; suggestions: string[] };

const STARTERS = ["What ships free?", "Best headphones?", "What's in my cart?", "What is your returns policy?"];

export function Assistant() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const counter = useRef(0);
  const titleId = useId();

  const run = useCallback(async (text: string, echo: boolean) => {
    const message = text.trim();
    if (!message) return;
    counter.current += 1;
    const id = counter.current;
    if (echo) setTurns((previous) => [...previous, { id, role: "user", text: message }]);
    setDraft("");
    setPending(true);
    setError(null);
    setLastQuery(message);
    try {
      const response = await askAssistant(message);
      counter.current += 1;
      setTurns((previous) => [
        ...previous,
        {
          id: counter.current,
          role: "assistant",
          text: typeof response.reply === "string" && response.reply.trim() ? response.reply : "I'm not sure about that one yet.",
          products: Array.isArray(response.products) ? response.products : [],
          suggestions: Array.isArray(response.suggestions) ? response.suggestions : [],
        },
      ]);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    const node = panelRef.current;
    node?.addEventListener("keydown", onKeyDown);
    return () => node?.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [turns, pending, error]);

  return (
    <div className="assistant">
      <button
        ref={launcherRef}
        type="button"
        className={`assistant-launcher${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-controls="assistant-panel"
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
          <path
            d="M4 5.5h16v11H9.5L4 20.5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="9" cy="11" r="1.1" fill="currentColor" />
          <circle cx="12.5" cy="11" r="1.1" fill="currentColor" />
          <circle cx="16" cy="11" r="1.1" fill="currentColor" />
        </svg>
        <span>Ask about this shop</span>
      </button>

      {open ? (
        <div
          className="assistant-panel"
          id="assistant-panel"
          ref={panelRef}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
        >
          <div className="assistant-head">
            <div>
              <p className="assistant-title" id={titleId}>
                Shop assistant
              </p>
              <p className="assistant-sub">Answers from the live catalogue</p>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close assistant"
              onClick={() => {
                setOpen(false);
                launcherRef.current?.focus();
              }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div className="assistant-log" ref={logRef} role="log" aria-live="polite" aria-relevant="additions text">
            {turns.length === 0 && !pending ? (
              <div className="assistant-intro">
                <p>
                  Ask about sizing, shipping, stock or what is in your cart. I can only recommend pieces that are in the
                  catalogue.
                </p>
                <div className="assistant-chips">
                  {STARTERS.map((starter) => (
                    <button key={starter} type="button" className="chip chip-button" onClick={() => void run(starter, true)}>
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {turns.map((turn) =>
              turn.role === "user" ? (
                <div className="msg msg-user" key={turn.id}>
                  <p>{turn.text}</p>
                </div>
              ) : (
                <div className="msg msg-bot" key={turn.id}>
                  <p className="msg-text">{turn.text}</p>
                  {turn.products.length > 0 ? (
                    <ul className="msg-products">
                      {turn.products.slice(0, 3).map((product) => (
                        <li key={product.id}>
                          <Link to={`/products/${product.slug}`} className="msg-product">
                            <img src={product.hero} alt="" width={44} height={44} loading="lazy" />
                            <span>
                              <span className="msg-product-title">{product.title}</span>
                              <span className="msg-product-meta">
                                {money(product.priceCents)}
                                {product.inventory <= 0 ? " · sold out" : ""}
                              </span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {turn.suggestions.length > 0 ? (
                    <div className="assistant-chips">
                      {turn.suggestions.slice(0, 4).map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          className="chip chip-button"
                          onClick={() => void run(suggestion, true)}
                          disabled={pending}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ),
            )}

            {pending ? (
              <p className="msg msg-bot msg-pending" role="status">
                <span className="spinner" aria-hidden="true" /> Looking that up…
              </p>
            ) : null}
          </div>

          {error ? (
            <div className="alert alert-inline" role="alert">
              <p className="alert-body">{error}</p>
              {lastQuery ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => void run(lastQuery, false)}>
                  Try again
                </button>
              ) : null}
            </div>
          ) : null}

          <form
            className="assistant-form"
            onSubmit={(event) => {
              event.preventDefault();
              void run(draft, true);
            }}
          >
            <label className="sr-only" htmlFor="assistant-input">
              Message the shop assistant
            </label>
            <input
              id="assistant-input"
              ref={inputRef}
              className="input"
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask a question…"
              autoComplete="off"
              maxLength={400}
            />
            <button type="submit" className="btn btn-solid btn-icon" disabled={pending || draft.trim().length === 0}>
              <span className="sr-only">Send message</span>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <path
                  d="M5 12h13M12 6l6 6-6 6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
