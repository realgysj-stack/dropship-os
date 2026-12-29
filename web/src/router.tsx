import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from "react";

/** Vite's BASE_URL, e.g. "/elberto-shops/". Empty string when served from a domain root. */
export const BASE_PATH = import.meta.env.BASE_URL.replace(/\/+$/, "");

export type Location = { pathname: string; search: string };
export type NavigateOptions = { replace?: boolean; state?: unknown };

function readLocation(): Location {
  const raw = window.location.pathname || "/";
  let path = raw;
  if (BASE_PATH && (raw === BASE_PATH || raw.startsWith(`${BASE_PATH}/`))) path = raw.slice(BASE_PATH.length) || "/";
  else if (BASE_PATH.endsWith("/index.html") && raw === BASE_PATH.slice(0, -"/index.html".length)) path = "/";
  if (!path.startsWith("/")) path = `/${path}`;
  return { pathname: path, search: window.location.search };
}

type RouterValue = {
  location: Location;
  navigate: (to: string, options?: NavigateOptions) => void;
};

const RouterContext = createContext<RouterValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState<Location>(readLocation);

  useEffect(() => {
    const onPopState = () => setLocation(readLocation());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [location.pathname]);

  const navigate = useCallback((to: string, options?: NavigateOptions) => {
    const next = to.startsWith("/") ? to : `/${to}`;
    const url = `${BASE_PATH}${next}`;
    if (url === `${window.location.pathname}${window.location.search}`) return;
    if (options?.replace) window.history.replaceState(options.state ?? {}, "", url);
    else window.history.pushState(options?.state ?? {}, "", url);
    setLocation(readLocation());
  }, []);

  const value = useMemo(() => ({ location, navigate }), [location, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const context = useContext(RouterContext);
  if (!context) throw new Error("useRouter must be used inside RouterProvider");
  return context;
}

export function useNavigate(): RouterValue["navigate"] {
  return useRouter().navigate;
}

export function useLocation(): Location {
  return useRouter().location;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** A plain-history anchor: real href for middle-click and crawlers, SPA nav on click. */
export function Link({
  to,
  children,
  onClick,
  ...rest
}: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const { navigate } = useRouter();

  if (!to.startsWith("/")) {
    return (
      <a href={to} onClick={onClick} {...rest}>
        {children}
      </a>
    );
  }

  return (
    <a
      href={`${BASE_PATH}${to}`}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (rest.target && rest.target !== "_self") return;
        event.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

/** Matches `/products/:slug` style patterns against the current pathname. */
export function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const patternParts = pattern.split("/").filter(Boolean);
  const pathParts = pathname.split("/").filter(Boolean);
  if (patternParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patternParts.length; i += 1) {
    const expected = patternParts[i]!;
    const actual = pathParts[i]!;
    if (expected.startsWith(":")) params[expected.slice(1)] = decodeURIComponent(actual);
    else if (expected !== actual) return null;
  }
  return params;
}
