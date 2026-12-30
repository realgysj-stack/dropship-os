import { useId, useState, type FormEvent } from "react";
import { Link, useNavigate } from "../router";
import { currentStoreSlug, getOrder } from "../lib/api";
import { shopHomePath } from "../lib/paths";
import { useAsyncData } from "../lib/use-async-data";
import { formatDate, formatDateTime, money } from "../lib/format";
import { ErrorNotice, PageLoading } from "../components/ui";

type HistoryState = { email?: string; justPlaced?: boolean } | null;

function readHistoryState(): HistoryState {
  const state = window.history.state;
  if (state && typeof state === "object" && ("email" in state || "justPlaced" in state)) {
    return state as HistoryState;
  }
  return null;
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  processing: "Processing",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

export function OrderPage({ number }: { number: string }) {
  const historyState = readHistoryState();
  const [email, setEmail] = useState(historyState?.email ?? "");
  const [submittedEmail, setSubmittedEmail] = useState(historyState?.email ?? "");
  // The page stays mounted when the shopper moves between order numbers, so the email from the
  // previous order (kept in history state) has to be dropped when the number changes.
  const [lastNumber, setLastNumber] = useState(number);
  const [attempt, setAttempt] = useState(0);
  if (lastNumber !== number) {
    setLastNumber(number);
    setEmail(historyState?.email ?? "");
    setSubmittedEmail(historyState?.email ?? "");
    setAttempt(0);
  }

  if (number === "lookup") {
    return <OrderLookupForm />;
  }

  if (!submittedEmail) {
    return (
      <div className="page">
        <div className="shell shell-narrow">
          <header className="page-head page-head-tight">
            <p className="eyebrow">Order status</p>
            <h1 className="page-title">Find order {number}</h1>
            <p className="page-lede">
              For privacy, enter the email address used at checkout. The same message shows for a wrong email and an
              unknown order.
            </p>
          </header>
          <form
            className="gate-form"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault();
              const value = email.trim();
              if (!value) return;
              setSubmittedEmail(value);
            }}
          >
            <div className="field">
              <label className="field-label" htmlFor="order-email">
                Email address
              </label>
              <input
                id="order-email"
                className="input"
                type="email"
                value={email}
                autoComplete="email"
                required
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-solid">
              View order
            </button>
            <p className="form-note">
              Looking for another order?{" "}
              <Link to="/order/lookup" className="text-link">
                Track any order
              </Link>
              .
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <OrderResult
      number={number}
      email={submittedEmail}
      attempt={attempt}
      justPlaced={Boolean(historyState?.justPlaced)}
      onChangeEmail={(next: string) => {
        // Retrying with the same address must still re-request the order, so it bumps a nonce
        // instead of setting an identical email.
        if (next === submittedEmail) setAttempt((value) => value + 1);
        else {
          setSubmittedEmail(next);
          setEmail(next);
          setAttempt(0);
        }
      }}
    />
  );
}

function OrderResult({
  number,
  email,
  attempt,
  justPlaced,
  onChangeEmail,
}: {
  number: string;
  email: string;
  attempt: number;
  justPlaced: boolean;
  onChangeEmail: (email: string) => void;
}) {
  const order = useAsyncData(() => getOrder(number, email).then((response) => response.order), [
    number,
    email,
    attempt,
  ]);

  if (order.status === "loading") {
    return (
      <div className="page">
        <div className="shell shell-narrow">
          <PageLoading label="Looking up your order" />
        </div>
      </div>
    );
  }

  if (order.status === "error" || !order.data) {
    return (
      <div className="page">
        <div className="shell shell-narrow">
          <header className="page-head page-head-tight">
            <p className="eyebrow">Order status</p>
            <h1 className="page-title">Order {number}</h1>
          </header>
          <ErrorNotice
            title="We couldn't open this order"
            message={order.error ?? "Please check the order number and email, then try again."}
          />
          <EmailRetryForm email={email} onSubmit={onChangeEmail} />
          <p className="mt-6">
            <Link to="/order/lookup" className="text-link">
              Track a different order
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const data = order.data;
  const statusLabel = STATUS_LABELS[data.status] ?? data.status;
  const timeline = Array.isArray(data.timeline) ? data.timeline : [];
  const items = Array.isArray(data.items) ? data.items : [];

  return (
    <div className="page">
      <div className="shell shell-medium">
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li>
              <Link to="/">Home</Link>
            </li>
            <li>
              <span aria-current="page">Order {data.number}</span>
            </li>
          </ol>
        </nav>

        {justPlaced ? (
          <div className="confirmation" role="status">
            <p className="eyebrow">Order confirmed</p>
            <p className="confirmation-title">Thank you — your order is in.</p>
            <p className="confirmation-body">
              A confirmation is on its way to {email}. Keep the number {data.number} handy for tracking.
            </p>
          </div>
        ) : null}

        <header className="order-head">
          <div>
            <p className="eyebrow">Order {data.number}</p>
            <h1 className="page-title">Placed {formatDate(data.createdAt)}</h1>
          </div>
          <span className={`status status-${data.status}`}>{statusLabel}</span>
        </header>

        <div className="order-grid">
          <section className="order-panel" aria-label="Order timeline">
            <h2 className="panel-title">Progress</h2>
            <ol className="timeline">
              {timeline.map((step, index) => (
                <li key={`${step.label}-${index}`} className={step.done ? "is-done" : ""}>
                  <span className="timeline-dot" aria-hidden="true" />
                  <div>
                    <p className="timeline-label">
                      {step.label}
                      <span className="sr-only">{step.done ? " — complete" : " — pending"}</span>
                    </p>
                    <p className="timeline-at">{step.at ? formatDateTime(step.at) : "Pending"}</p>
                  </div>
                </li>
              ))}
            </ol>
            <dl className="order-meta">
              <div>
                <dt>Payment</dt>
                <dd>{data.paymentStatus}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>{money(data.totalCents)}</dd>
              </div>
            </dl>
          </section>

          <section className="order-panel order-items" aria-label="Items">
            <h2 className="panel-title">Items</h2>
            <ul>
              {items.map((item, index) => (
                <li key={`${item.title}-${index}`}>
                  {item.image ? <img src={item.image} alt="" width={64} height={80} loading="lazy" /> : null}
                  <div className="order-item-body">
                    <p className="order-item-title">{item.title}</p>
                    <p className="order-item-meta">
                      {item.variantName ? `${item.variantName} · ` : ""}Qty {item.qty}
                    </p>
                  </div>
                  <span className="order-item-total">{money(item.unitPriceCents * item.qty)}</span>
                </li>
              ))}
            </ul>

            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(data.subtotalCents)}</dd>
              </div>
              {data.discountCents > 0 ? (
                <div className="totals-discount">
                  <dt>Discount</dt>
                  <dd>−{money(data.discountCents)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Shipping</dt>
                <dd>{data.shippingCents === 0 ? "Free" : money(data.shippingCents)}</dd>
              </div>
              <div>
                <dt>Tax</dt>
                <dd>{money(data.taxCents)}</dd>
              </div>
              <div className="totals-grand">
                <dt>Total</dt>
                <dd>{money(data.totalCents)}</dd>
              </div>
            </dl>
          </section>
        </div>

        <div className="order-actions">
          <Link to={shopHomePath(currentStoreSlug())} className="btn btn-solid">
            Keep shopping
          </Link>
          <Link to="/policies/returns" className="btn btn-quiet">
            Returns policy
          </Link>
          <Link to="/order/lookup" className="text-link text-link-block">
            Look up another order
          </Link>
        </div>
      </div>
    </div>
  );
}

function EmailRetryForm({ email, onSubmit }: { email: string; onSubmit: (email: string) => void }) {
  const [value, setValue] = useState(email);
  const id = useId();
  return (
    <form
      className="gate-form"
      onSubmit={(event) => {
        event.preventDefault();
        const next = value.trim();
        if (next) onSubmit(next);
      }}
    >
      <div className="field">
        <label className="field-label" htmlFor={`${id}-email`}>
          Try a different email
        </label>
        <input
          id={`${id}-email`}
          className="input"
          type="email"
          value={value}
          autoComplete="email"
          required
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      <button type="submit" className="btn btn-solid">
        View order
      </button>
    </form>
  );
}

function OrderLookupForm() {
  const navigate = useNavigate();
  const [orderNumber, setOrderNumber] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="page">
      <div className="shell shell-narrow">
        <header className="page-head page-head-tight">
          <p className="eyebrow">Order status</p>
          <h1 className="page-title">Track an order</h1>
          <p className="page-lede">Enter the order number from your confirmation email and the email used at checkout.</p>
        </header>

        {error ? <ErrorNotice title="Check those details" message={error} /> : null}

        <form
          className="gate-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const number = orderNumber.trim();
            const mail = email.trim();
            if (!number || !mail) {
              setError("Both an order number and an email address are required.");
              return;
            }
            setError(null);
            navigate(`/order/${encodeURIComponent(number)}`, { state: { email: mail } });
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor="lookup-number">
              Order number
            </label>
            <input
              id="lookup-number"
              className="input"
              type="text"
              value={orderNumber}
              autoComplete="off"
              placeholder="e.g. NW-1042"
              required
              onChange={(event) => setOrderNumber(event.target.value)}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="lookup-email">
              Email address
            </label>
            <input
              id="lookup-email"
              className="input"
              type="email"
              value={email}
              autoComplete="email"
              required
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-solid">
            Track order
          </button>
        </form>

        <div className="order-help">
          <h2 className="panel-title">Can&rsquo;t find it?</h2>
          <p>
            Check the confirmation email for the exact number, or read the{" "}
            <Link to="/policies/shipping" className="text-link">
              shipping policy
            </Link>{" "}
            for delivery windows.
          </p>
        </div>
      </div>
    </div>
  );
}

