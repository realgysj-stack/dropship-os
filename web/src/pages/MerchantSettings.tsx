import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "../router";
import { getMerchantSettings, getMerchantToken } from "../lib/api";
import type { MerchantSettings } from "../lib/types";
import { ErrorNotice, Skeleton } from "../components/ui";
import { StoreProfileSection } from "../components/settings/StoreProfileSection";
import { ShippingSection } from "../components/settings/ShippingSection";
import { DiscountsSection } from "../components/settings/DiscountsSection";
import { CredentialsSection } from "../components/settings/CredentialsSection";
import { SettingsSkeleton, errorText } from "../components/settings/shared";

/**
 * The workshop's settings area. Four sections behind one set of tabs, each reachable by URL
 * (`?tab=discounts`) so a hard refresh lands where the merchant left off. Every read and
 * write is scoped by the merchant bearer token; no shop id is ever part of a request.
 */

const TABS = [
  { id: "profile", label: "Store profile" },
  { id: "discounts", label: "Discounts" },
  { id: "shipping", label: "Shipping" },
  { id: "credentials", label: "Credentials" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function MerchantSettingsPage() {
  const params = useSearchParams();
  const requested = params.get("tab") ?? "";
  const tab: TabId = TABS.find((entry) => entry.id === requested)?.id ?? "profile";
  const [token] = useState<string | null>(() => getMerchantToken());

  if (!token) {
    return (
      <div className="page workshop-page settings-page">
        <div className="shell shell-narrow settings-locked">
          <p className="eyebrow">Shop settings</p>
          <h1 className="settings-title">Sign in to change your shop.</h1>
          <p className="settings-sub">
            Settings belong to one shop and one merchant. Open your workshop to sign in, then come back
            here.
          </p>
          <div className="set-actions">
            <Link to="/merchant" className="btn btn-solid">
              Open the workshop
            </Link>
            <Link to="/sell" className="btn btn-quiet">
              Open a shop instead
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <SettingsWorkspace token={token} tab={tab} />;
}

type SettingsState = {
  status: "loading" | "ready" | "error";
  data: MerchantSettings | null;
  error: string;
};

function SettingsWorkspace({ token, tab }: { token: string; tab: TabId }) {
  const [state, setState] = useState<SettingsState>({ status: "loading", data: null, error: "" });

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading", error: "" }));
    try {
      const data = await getMerchantSettings(token);
      setState({ status: "ready", data, error: "" });
    } catch (error) {
      setState((current) => ({
        status: current.data ? "ready" : "error",
        data: current.data,
        error: errorText(error, "We couldn't load your shop settings. Please try again."),
      }));
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const data = state.data;
  const shopName = data?.store.name ?? "Your shop";

  return (
    <div className="page workshop-page settings-page">
      <div className="shell settings-shell">
        <header className="settings-head">
          <div className="settings-head-copy">
            <p className="eyebrow">Shop settings</p>
            <h1 className="settings-title" id="settings-title">
              {data ? (
                shopName
              ) : (
                <Skeleton className="skeleton-line" style={{ width: "11rem", height: "1.55rem" }} />
              )}
            </h1>
            <p className="settings-sub">
              The shop itself, its discounts, shipping and supplier credentials. Everything here applies the
              moment you save it.
            </p>
          </div>
          <div className="settings-head-actions">
            <Link to="/merchant" className="btn btn-outline btn-sm">
              Back to workshop
            </Link>
          </div>
        </header>

        <nav className="set-tabs" aria-label="Settings sections">
          {TABS.map((entry) => (
            <Link
              key={entry.id}
              to={`/merchant/settings?tab=${entry.id}`}
              className="set-tab"
              aria-current={tab === entry.id ? "page" : undefined}
            >
              {entry.label}
            </Link>
          ))}
        </nav>

        <div className="settings-body">
          {!data && state.status === "loading" ? <SettingsSkeleton rows={5} /> : null}

          {!data && state.status === "error" ? (
            <>
              <ErrorNotice
                title="We couldn't open your settings"
                message={state.error}
                onRetry={() => void load()}
              />
              <p className="settings-sub">
                If your session has ended,{" "}
                <Link to="/merchant" className="text-link">
                  sign in again in the workshop
                </Link>
                .
              </p>
            </>
          ) : null}

          {data && tab === "profile" ? (
            <StoreProfileSection
              token={token}
              data={data}
              onSaved={(next) => setState({ status: "ready", data: next, error: "" })}
            />
          ) : null}

          {data && tab === "discounts" ? (
            <DiscountsSection token={token} currency={data.store.currency} shopName={data.store.name} />
          ) : null}

          {data && tab === "shipping" ? (
            <ShippingSection
              token={token}
              data={data}
              onSaved={(next) => setState({ status: "ready", data: next, error: "" })}
            />
          ) : null}

          {data && tab === "credentials" ? <CredentialsSection token={token} /> : null}
        </div>
      </div>
    </div>
  );
}
