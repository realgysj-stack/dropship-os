import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  addToCart as addToCartRequest,
  applyDiscountCode,
  currentStoreSlug,
  errorMessage,
  getCart,
  isAbortError,
  removeCartLine,
  updateCartLine,
} from "./api";
import { useLocation } from "../router";
import type { Cart } from "./types";

type CartStatus = "loading" | "ready" | "error";

type CartContextValue = {
  cart: Cart | null;
  status: CartStatus;
  error: string | null;
  itemCount: number;
  refresh: () => Promise<void>;
  addItem: (input: { productId: number; variantId?: number; qty: number }) => Promise<Cart>;
  setQuantity: (id: string | number, qty: number) => Promise<Cart>;
  removeItem: (id: string | number) => Promise<Cart>;
  applyDiscount: (code: string) => Promise<Cart>;
  replaceCart: (cart: Cart) => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [status, setStatus] = useState<CartStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await getCart();
      if (!mounted.current) return;
      setCart(next);
      setError(null);
      setStatus("ready");
    } catch (err) {
      if (isAbortError(err) || !mounted.current) return;
      setError(errorMessage(err));
      setStatus("error");
    }
  }, []);

  // The cart belongs to a shop, and the shop comes from the URL. Reloading on every
  // navigation keeps the cart in step when a shopper moves between shopfronts.
  const { pathname } = useLocation();
  const scope = currentStoreSlug();
  useEffect(() => {
    void refresh();
  }, [refresh, pathname, scope]);

  const addItem = useCallback(
    async (input: { productId: number; variantId?: number; qty: number }) => {
      const next = await addToCartRequest(input);
      setCart(next);
      setStatus("ready");
      setError(null);
      return next;
    },
    [],
  );

  const setQuantity = useCallback(async (id: string | number, qty: number) => {
    const next = await updateCartLine(id, qty);
    setCart(next);
    setStatus("ready");
    setError(null);
    return next;
  }, []);

  const removeItem = useCallback(async (id: string | number) => {
    const next = await removeCartLine(id);
    setCart(next);
    setStatus("ready");
    setError(null);
    return next;
  }, []);

  const applyDiscount = useCallback(async (code: string) => {
    const next = await applyDiscountCode(code);
    setCart(next);
    setStatus("ready");
    setError(null);
    return next;
  }, []);

  const replaceCart = useCallback((next: Cart) => {
    setCart(next);
    setStatus("ready");
    setError(null);
  }, []);

  const itemCount = useMemo(
    () => (cart ? cart.lines.reduce((sum, line) => sum + (Number.isFinite(line.qty) ? line.qty : 0), 0) : 0),
    [cart],
  );

  const value = useMemo(
    () => ({ cart, status, error, itemCount, refresh, addItem, setQuantity, removeItem, applyDiscount, replaceCart }),
    [cart, status, error, itemCount, refresh, addItem, setQuantity, removeItem, applyDiscount, replaceCart],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside CartProvider");
  return context;
}
