import { Link } from "../router";
import { listStores } from "../lib/api";
import { BRAND_NAME } from "../lib/brand";
import { useAsyncData } from "../lib/use-async-data";
import { ShopCard } from "../components/ShopCard";
import { EmptyState, ErrorNotice, PageLoading } from "../components/ui";

/** The public directory of live shops. */
export function ShopsPage() {
  const directory = useAsyncData((signal) => listStores(signal), []);
  const stores = directory.data ?? [];

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head">
          <p className="eyebrow">The directory</p>
          <h1 className="page-title">Every shop in {BRAND_NAME}</h1>
          <p className="page-lede">
            Each address below belongs to someone running their own shopfront on our catalogue. Pick a name and see
            what they have on the shelf.
          </p>
        </header>

        {directory.status === "error" ? (
          <ErrorNotice
            title="We couldn't load the shop directory"
            message={directory.error ?? "Please try again in a moment."}
            onRetry={directory.reload}
          />
        ) : directory.status === "loading" && stores.length === 0 ? (
          <PageLoading label="Loading shops" />
        ) : stores.length === 0 ? (
          <EmptyState
            title="No shops open yet"
            message="The street is quiet for now. Shops appear here the moment a shopkeeper opens their doors."
          >
            <Link to="/sell" className="btn btn-solid">
              Open a shop
            </Link>
            <Link to="/" className="btn btn-quiet">
              Back home
            </Link>
          </EmptyState>
        ) : (
          <>
            <p className="results-count" role="status" aria-live="polite">
              {stores.length === 1 ? "1 shop open" : `${stores.length} shops open`}
            </p>
            <div className="shop-grid shop-grid-directory">
              {stores.map((store) => (
                <ShopCard store={store} key={store.slug} featured />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
