import { useCallback, useEffect, useState } from "react";
import { errorMessage, isAbortError } from "./api";

export type AsyncState<T> = {
  status: "loading" | "ready" | "error";
  data: T | null;
  error: string | null;
  reload: () => void;
};

/**
 * Small fetch hook with abort handling and a manual reload. `deps` must keep a stable length.
 * Previous data is kept while reloading so lists don't flash empty on every keystroke.
 */
export function useAsyncData<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]): AsyncState<T> {
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; data: T | null; error: string | null }>({
    status: "loading",
    data: null,
    error: null,
  });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((previous) => ({ status: "loading", data: previous.data, error: null }));
    load(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ status: "ready", data, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        setState({ status: "error", data: null, error: errorMessage(error) });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  return { ...state, reload };
}
