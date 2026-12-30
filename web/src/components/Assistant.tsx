import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { askAssistant, currentStoreSlug, errorMessage, isAbortError } from "../lib/api";
import { productPath } from "../lib/paths";
import { useCart } from "../lib/cart-context";
import { money } from "../lib/format";
import type {
  AssistantAction,
  AssistantConfirmation,
  AssistantHandoff,
  AssistantHistoryMessage,
  AssistantProduct,
  Cart,
  CartLine,
} from "../lib/types";
import { Link, useLocation } from "../router";
import { Stars } from "./ui";

/* ------------------------------------------------------------------ constants */

const STORE_KEY = "dos_assistant_v2";
/** A request that never answers must not leave the composer disabled for good. */
const REQUEST_TIMEOUT_MS = 30000;
const TIMEOUT_MESSAGE = "That took longer than expected, so I stopped waiting. Please try again.";
const PANEL_ID = "asst-panel";
const MAX_TURNS = 40;
/** The API refuses bodies over 8 KB, so the transcript sent with a turn is trimmed by size too. */
const MAX_HISTORY_BYTES = 4000;
const MAX_HISTORY_TURN_CHARS = 700;

/**
 * Keep the most recent turns that fit the request budget. The storefront can hold 40 turns, and
 * sending all of them can exceed the API's body limit, which would fail the whole turn.
 */
function trimHistory(history: AssistantHistoryMessage[]): AssistantHistoryMessage[] {
  const kept: AssistantHistoryMessage[] = [];
  let bytes = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const turn = history[index];
    if (!turn) continue;
    const text =
      turn.text.length > MAX_HISTORY_TURN_CHARS
        ? `${turn.text.slice(0, MAX_HISTORY_TURN_CHARS)}…`
        : turn.text;
    const size = new TextEncoder().encode(text).length + 24;
    if (kept.length > 0 && bytes + size > MAX_HISTORY_BYTES) break;
    kept.push({ role: turn.role, text });
    bytes += size;
  }
  return kept.reverse();
}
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
  cart: Cart | null;
  confirmation: AssistantConfirmation | null;
};
type Turn = UserTurn | BotTurn;

type Bootstrap = { turns: Turn[]; open: boolean; seen: boolean; conversationId: string | null };

/* --------------------------------------------------------------- persistence */

/**
 * The storefront a transcript belongs to. Two shops in one tab are two separate
 * conversations, so the storage key carries the slug and every stored payload records
 * the store it was written for.
 */
function storeScope(): string | null {
  return currentStoreSlug();
}

function storageKey(scope: string | null): string {
  return scope ? `${STORE_KEY}:${scope}` : STORE_KEY;
}

const MAX_TIME = 8.64e15;

/** A timestamp `new Date()` and `Intl` can render without throwing. */
function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_TIME;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Rebuilt field by field: a card missing a price or a hero can never reach render. */
function normaliseProducts(value: unknown): AssistantProduct[] {
  if (!Array.isArray(value)) return [];
  const products: AssistantProduct[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const product = item as Record<string, unknown>;
    const { id, slug, title, hero, priceCents, compareAtCents } = product;
    if (typeof id !== "number" || !Number.isFinite(id)) continue;
    if (!isText(slug) || !isText(title) || !isText(hero)) continue;
    if (typeof priceCents !== "number" || !Number.isFinite(priceCents)) continue;
    products.push({
      id,
      slug,
      title,
      subtitle: asText(product.subtitle),
      hero,
      priceCents,
      compareAtCents: typeof compareAtCents === "number" && Number.isFinite(compareAtCents) ? compareAtCents : null,
      rating: asCount(product.rating),
      reviews: asCount(product.reviews),
      inventory: asCount(product.inventory),
      category: asText(product.category),
      channel: product.channel === "dropshipping" ? "dropshipping" : "merch",
      badge: typeof product.badge === "string" ? product.badge : null,
    });
  }
  return products.slice(0, 3);
}

/** A stored turn becomes a Turn only if every field render depends on is sound. */
function toTurn(value: unknown): Turn | null {
  if (!value || typeof value !== "object") return null;
  const turn = value as Record<string, unknown>;
  const { id, text, at } = turn;
  if (!isText(id) || !isText(text) || !isTime(at)) return null;
  if (turn.role === "user") return { id, role: "user", text, at };
  if (turn.role !== "assistant") return null;
  return {
    id,
    role: "assistant",
    text,
    at,
    products: normaliseProducts(turn.products),
    suggestions: normaliseStrings(turn.suggestions, 4),
    actions: normaliseActions(turn.actions),
    handoff: normaliseHandoff(turn.handoff),
    cart: normaliseCart(turn.cart),
    // A stale confirmation must not survive a reload with its buttons live.
    confirmation: null,
  };
}

function normaliseTurns(value: unknown): Turn[] {
  if (!Array.isArray(value)) return [];
  const turns: Turn[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    const turn = toTurn(item);
    if (!turn) continue;
    if (ids.has(turn.id)) turn.id = `${turn.id}-${turns.length}`;
    ids.add(turn.id);
    turns.push(turn);
  }
  return turns.slice(-MAX_TURNS);
}

function parseBootstrap(raw: string | null, scope: string | null): Bootstrap | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const owner = typeof parsed.store === "string" ? parsed.store : null;
    // Transcripts written before the key was store-scoped record no owner. They are
    // only safe for the default storefront, where the old key is that store's key.
    if (owner !== scope) return null;
    return {
      turns: normaliseTurns(parsed.turns),
      open: parsed.open === true,
      seen: parsed.seen === true,
      conversationId: normaliseConversationId(parsed.conversationId),
    };
  } catch {
    return null;
  }
}

function readStored(): Bootstrap {
  const empty: Bootstrap = { turns: [], open: false, seen: false, conversationId: null };
  try {
    const scope = storeScope();
    const scoped = parseBootstrap(window.sessionStorage.getItem(storageKey(scope)), scope);
    if (scoped) return scoped;
    // The unscoped key is read only as a fallback, and only when it proves it belongs
    // to this same store. Another shop's transcript is never shown or resent.
    if (scope) {
      const legacy = parseBootstrap(window.sessionStorage.getItem(STORE_KEY), scope);
      if (legacy) return legacy;
    }
    return empty;
  } catch {
    return empty;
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

/** Focus can only land on something the visitor can actually see. */
function isVisible(el: HTMLElement | null): el is HTMLElement {
  return !!el && el.isConnected && el.getClientRects().length > 0;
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

function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normaliseCartLine(value: unknown): CartLine | null {
  if (!value || typeof value !== "object") return null;
  const line = value as Record<string, unknown>;
  const id = line.id;
  const hasId = typeof id === "string" || (typeof id === "number" && Number.isFinite(id));
  if (!hasId) return null;
  if (!isCents(line.productId) || !isText(line.slug) || !isText(line.title) || !isText(line.image)) return null;
  if (!isCents(line.qty) || !isCents(line.unitPriceCents) || !isCents(line.lineTotalCents)) return null;
  if (!isCents(line.inventory)) return null;
  return {
    id: id as string | number,
    productId: line.productId,
    slug: line.slug,
    title: line.title,
    image: line.image,
    variantName: asText(line.variantName),
    qty: line.qty,
    unitPriceCents: line.unitPriceCents,
    lineTotalCents: line.lineTotalCents,
    inventory: line.inventory,
  };
}

/** A summary with a missing line would misstate the totals, so any bad part drops it. */
function normaliseCart(value: unknown): Cart | null {
  if (!value || typeof value !== "object") return null;
  const cart = value as Record<string, unknown>;
  if (!Array.isArray(cart.lines) || cart.lines.length > 50) return null;
  const lines: CartLine[] = [];
  for (const item of cart.lines) {
    const line = normaliseCartLine(item);
    if (!line) return null;
    lines.push(line);
  }
  const totals = [cart.subtotalCents, cart.discountCents, cart.shippingCents, cart.taxCents, cart.totalCents];
  if (!totals.every(isCents)) return null;
  const threshold = isCents(cart.freeShippingThresholdCents) ? cart.freeShippingThresholdCents : 0;
  return {
    lines,
    subtotalCents: cart.subtotalCents as number,
    discountCents: cart.discountCents as number,
    shippingCents: cart.shippingCents as number,
    taxCents: cart.taxCents as number,
    totalCents: cart.totalCents as number,
    freeShippingThresholdCents: threshold,
    discountCode: typeof cart.discountCode === "string" && cart.discountCode.trim() ? cart.discountCode.trim() : null,
    discountMessage:
      typeof cart.discountMessage === "string" && cart.discountMessage.trim() ? cart.discountMessage.trim() : null,
  };
}

function normaliseConfirmation(value: unknown): AssistantConfirmation | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (!isText(raw.prompt) || !isText(raw.confirmText) || !isText(raw.cancelText)) return null;
  const confirmation: AssistantConfirmation = {
    prompt: raw.prompt.trim(),
    confirmText: raw.confirmText.trim(),
    cancelText: raw.cancelText.trim(),
  };
  const [action] = normaliseActions([raw.action]);
  if (action) confirmation.action = action;
  return confirmation;
}

function normaliseConversationId(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 200 ? value.trim() : null;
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

type BuyResult = { ok: boolean; text: string };

/** A compact add-to-cart control: quantity, one button, an inline result. */
function ProductBuy({ product }: { product: AssistantProduct }) {
  const { addItem } = useCart();
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BuyResult | null>(null);
  // Never offer more than the shelf has, and never more than 20.
  const max = Math.max(1, Math.min(20, product.inventory > 0 ? product.inventory : 1));

  const add = async () => {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      const cart = await addItem({ productId: product.id, qty });
      const inCart = cart.lines
        .filter((line) => line.productId === product.id)
        .reduce((sum, line) => sum + (Number.isFinite(line.qty) ? line.qty : 0), 0);
      setResult({ ok: true, text: inCart > 1 ? `Added — ${inCart} in your cart` : "Added to your cart" });
      setQty(1);
    } catch (caught) {
      // The backend's own reason is more useful than a generic message.
      setResult({ ok: false, text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="asst-buy">
      <div className="asst-qty" role="group" aria-label={`Quantity for ${product.title}`}>
        <button
          type="button"
          className="asst-qty-btn"
          onClick={() => setQty((current) => Math.max(1, current - 1))}
          disabled={busy || qty <= 1}
          aria-label={`Decrease quantity of ${product.title}`}
        >
          −
        </button>
        <span className="asst-qty-value">{qty}</span>
        <button
          type="button"
          className="asst-qty-btn"
          onClick={() => setQty((current) => Math.min(max, current + 1))}
          disabled={busy || qty >= max}
          aria-label={`Increase quantity of ${product.title}`}
        >
          +
        </button>
      </div>
      <button type="button" className="asst-add" onClick={() => void add()} disabled={busy}>
        {busy ? "Adding…" : "Add to cart"}
      </button>
      {result ? (
        result.ok ? (
          <p className="asst-buy-msg asst-buy-ok" role="status">
            {result.text}
          </p>
        ) : (
          <p className="asst-buy-msg asst-buy-bad" role="alert">
            {result.text}
          </p>
        )
      ) : null}
    </div>
  );
}

function ProductResults({ products, onNavigate }: { products: AssistantProduct[]; onNavigate: () => void }) {
  const shown = products.slice(0, 3);
  return (
    <ul className="asst-products" aria-label={shown.length === 1 ? "Product result" : "Product results"}>
      {shown.map((product) => {
        const storeSlug = currentStoreSlug();
        const productHref = productPath(storeSlug, product.slug);
        const href = storeSlug ? `${productHref}?channel=${product.channel}` : productHref;
        const soldOut = !(product.inventory > 0);
        const compare =
          typeof product.compareAtCents === "number" && product.compareAtCents > product.priceCents
            ? product.compareAtCents
            : null;
        return (
          <li key={product.id}>
            <div className={`asst-product${soldOut ? " is-out" : ""}`}>
              <Link to={href} className="asst-product-link" onClick={onNavigate}>
                <span className="asst-product-media">
                  <img src={product.hero} alt="" width={140} height={175} loading="lazy" decoding="async" />
                </span>
                <span className="asst-product-body">
                  <span className="asst-product-title">{product.title}</span>
                  <span className="asst-product-price">
                    <span className="asst-product-now">{money(product.priceCents)}</span>
                    {compare !== null ? (
                      <s className="asst-product-was" aria-hidden="true">
                        {money(compare)}
                      </s>
                    ) : null}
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
              {soldOut ? null : <ProductBuy product={product} />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* -------------------------------------------------------------- cart summary */

/** One small block: line quantities, the totals the server confirmed, the cart link. */
function CartSummary({ cart, onNavigate }: { cart: Cart; onNavigate: () => void }) {
  return (
    <div className="asst-cart" role="group" aria-label="Cart summary">
      {cart.lines.length > 0 ? (
        <ul className="asst-cart-lines">
          {cart.lines.map((line) => (
            <li key={line.id}>
              <span className="asst-cart-line-title">{line.title}</span>
              <span className="asst-cart-line-qty">×{line.qty}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="asst-cart-empty">Your cart is empty.</p>
      )}
      <dl className="asst-cart-totals">
        <div>
          <dt>Subtotal</dt>
          <dd>{money(cart.subtotalCents)}</dd>
        </div>
        {cart.discountCents > 0 ? (
          <div className="asst-cart-discount">
            <dt>Discount{cart.discountCode ? ` (${cart.discountCode})` : ""}</dt>
            <dd>−{money(cart.discountCents)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Shipping</dt>
          <dd>{cart.shippingCents === 0 ? "Free" : money(cart.shippingCents)}</dd>
        </div>
        <div>
          <dt>Tax</dt>
          <dd>{money(cart.taxCents)}</dd>
        </div>
        <div className="asst-cart-total">
          <dt>Total</dt>
          <dd>{money(cart.totalCents)}</dd>
        </div>
      </dl>
      <Link to="/cart" className="asst-cart-link" onClick={onNavigate}>
        View cart <ArrowIcon />
      </Link>
    </div>
  );
}

/* -------------------------------------------------------------- confirmation */

/**
 * A proposed destructive change: two buttons, disabled once the shopper picks one.
 * Only the newest confirmation in the transcript is answerable — an older one would
 * send a prompt the server has already moved past — and it takes focus when it
 * becomes answerable so a keyboard user does not have to walk back through the chips.
 */
function ConfirmationPrompt({
  confirmation,
  pending,
  active,
  onPrompt,
}: {
  confirmation: AssistantConfirmation;
  pending: boolean;
  active: boolean;
  onPrompt: (text: string) => void;
}) {
  const [choice, setChoice] = useState<"confirm" | "cancel" | null>(null);
  const used = choice !== null;
  const locked = used || pending || !active;
  const yesRef = useRef<HTMLButtonElement>(null);
  const focusedRef = useRef(false);

  useEffect(() => {
    // Once only: a later pending change must not pull the shopper out of the composer.
    if (focusedRef.current || used || pending || !active) return;
    focusedRef.current = true;
    yesRef.current?.focus({ preventScroll: true });
  }, [active, used, pending]);

  const answer = (kind: "confirm" | "cancel", text: string) => {
    if (locked) return;
    setChoice(kind);
    onPrompt(text);
  };
  return (
    <div className="asst-confirm">
      <p className="asst-confirm-prompt">{confirmation.prompt}</p>
      <div className="asst-confirm-actions">
        <button
          type="button"
          className="asst-confirm-yes"
          ref={yesRef}
          onClick={() => answer("confirm", confirmation.confirmText)}
          disabled={locked}
        >
          {pending && choice === "confirm" ? "Sending…" : confirmation.confirmText}
        </button>
        <button
          type="button"
          className="asst-confirm-no"
          onClick={() => answer("cancel", confirmation.cancelText)}
          disabled={locked}
        >
          {pending && choice === "cancel" ? "Sending…" : confirmation.cancelText}
        </button>
      </div>
    </div>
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
  const { search } = useLocation();
  /** The shop this conversation belongs to. Client-side navigation can change it. */
  const scope = useMemo(() => storeScope(), [search]);
  const [boot] = useState<Bootstrap>(readStored);
  const [open, setOpen] = useState(boot.open);
  const [seen, setSeen] = useState(boot.seen);
  const [turns, setTurns] = useState<Turn[]>(boot.turns);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string | null>(null);
  /** The server's conversation handle, kept with the transcript and cleared with it. */
  const [conversationId, setConversationId] = useState<string | null>(boot.conversationId);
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
  const conversationRef = useRef(conversationId);
  const pendingRef = useRef(false);
  const generationRef = useRef(0);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const openedRef = useRef(false);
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

  useEffect(() => {
    conversationRef.current = conversationId;
  }, [conversationId]);

  /** Leaving the page must not leave a request (or its timer) running. */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  /* A different shop is a different conversation: never show or resend one in the
     other, even when the switch happens without a page reload. */
  const scopeRef = useRef(scope);
  useEffect(() => {
    if (scopeRef.current === scope) return;
    scopeRef.current = scope;
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    setPending(false);
    setTurns([]);
    setError(null);
    setLastQuery(null);
    conversationRef.current = null;
    setConversationId(null);
  }, [scope]);

  /** Persist transcript and layout state under this store's own key; storage can be
   *  blocked, so never trust it. The store is recorded so a reader can verify the owner. */
  useEffect(() => {
    try {
      const owner = storeScope();
      window.sessionStorage.setItem(
        storageKey(owner),
        JSON.stringify({ store: owner, open, seen, conversationId, turns: turns.slice(-MAX_TURNS) }),
      );
    } catch {
      /* Private mode or a full quota — the conversation still works in memory. */
    }
  }, [open, seen, conversationId, turns]);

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
      const transcript = turnsRef.current;
      // Sending a message that is already the newest turn would put it in the history
      // twice: the request carries it once, as the message, not also as a prior turn.
      const last = transcript[transcript.length - 1];
      const repeated = last !== undefined && last.role === "user" && last.text === message;
      const history: AssistantHistoryMessage[] = trimHistory(
        (repeated ? transcript.slice(0, -1) : transcript).map((turn) => ({
          role: turn.role,
          text: turn.text,
        })),
      );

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

      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      // A request that never answers would otherwise disable the composer for the rest
      // of the visit, so it is abandoned rather than awaited forever.
      let timedOut = false;
      const timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
      const stale = () => generation !== generationRef.current || !mountedRef.current;

      try {
        const response = await askAssistant(message, {
          history,
          conversationId: conversationRef.current ?? undefined,
          signal: controller.signal,
        });
        if (stale()) return;
        const reply =
          typeof response.reply === "string" && response.reply.trim()
            ? response.reply
            : "I couldn't find an answer to that. Try asking about a product, an order, shipping or returns.";
        const botTurn: BotTurn = {
          id: nextId(),
          role: "assistant",
          text: reply,
          at: Date.now(),
          products: normaliseProducts(response.products),
          suggestions: normaliseStrings(response.suggestions, 4),
          actions: normaliseActions(response.actions),
          handoff: normaliseHandoff(response.handoff),
          cart: normaliseCart(response.cart),
          confirmation: normaliseConfirmation(response.confirmation),
        };
        const issued = normaliseConversationId(response.conversationId);
        if (issued && issued !== conversationRef.current) {
          conversationRef.current = issued;
          setConversationId(issued);
        }
        setTurns((previous) => [...previous, botTurn].slice(-MAX_TURNS));
      } catch (caught) {
        if (stale()) return;
        if (isAbortError(caught) && !timedOut) return;
        setError(timedOut ? TIMEOUT_MESSAGE : errorMessage(caught));
        // Put the message back if the composer is still empty, so nothing typed is lost —
        // unless it was echoed as a turn, which would show it twice. "Try again" resends it.
        if (!echo) setDraft((current) => (current.trim() ? current : sentDraft));
      } finally {
        window.clearTimeout(timer);
        if (abortRef.current === controller) abortRef.current = null;
        if (!stale()) {
          pendingRef.current = false;
          setPending(false);
        }
      }
    },
    [draft, nextId],
  );

  const sendPrompt = useCallback((text: string) => void send(text), [send]);

  const retry = useCallback(() => {
    if (!lastQuery || pendingRef.current) return;
    const transcript = turnsRef.current;
    const last = transcript[transcript.length - 1];
    // The failed turn is normally still the newest bubble, so echoing it again would
    // show the same message twice. Only echo when it is genuinely missing.
    const recorded = last !== undefined && last.role === "user" && last.text === lastQuery;
    void send(lastQuery, { echo: !recorded });
  }, [lastQuery, send]);

  /* ---------------------------------------------------------------- panel UI */

  /** Closing only updates state: focus is restored once the panel is gone, because on
   *  mobile the launcher is display:none while the panel is open and cannot take focus. */
  const closePanel = useCallback(() => {
    setOpen(false);
  }, []);

  const resetChat = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    setPending(false);
    setTurns([]);
    setError(null);
    setDraft("");
    setLastQuery(null);
    conversationRef.current = null;
    setConversationId(null);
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

  /* Remember what opened the panel, and hand focus back to something visible on close. */
  useEffect(() => {
    if (open) {
      const active = document.activeElement;
      returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      openedRef.current = true;
      return;
    }
    if (!openedRef.current) return;
    openedRef.current = false;
    const target = isVisible(launcherRef.current)
      ? launcherRef.current
      : isVisible(returnFocusRef.current)
        ? returnFocusRef.current
        : null;
    target?.focus({ preventScroll: true });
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
      const outside = !(active instanceof Node) || !root.contains(active);
      if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || outside)) {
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
  const lastAssistant = [...turns].reverse().find((turn) => turn.role === "assistant");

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
              <button
                type="button"
                className="asst-iconbtn asst-newchat"
                aria-label="Start a new chat"
                onClick={resetChat}
              >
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
                    {turn.cart ? <CartSummary cart={turn.cart} onNavigate={closePanel} /> : null}
                    {turn.handoff ? <Handoff handoff={turn.handoff} /> : null}
                    {turn.confirmation ? (
                      <ConfirmationPrompt
                        confirmation={turn.confirmation}
                        pending={pending}
                        active={turn.id === lastAssistant?.id}
                        onPrompt={sendPrompt}
                      />
                    ) : null}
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
