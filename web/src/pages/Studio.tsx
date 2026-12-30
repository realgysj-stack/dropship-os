import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "../router";
import { ApiError, errorMessage, getMerchantLayout, getMerchantSettings, getMerchantToken, listStoreProducts, saveMerchantLayout } from "../lib/api";
import type { Product, PublicStore, StoreLayout } from "../lib/types";
import { Canvas, type DeviceWidth } from "../components/studio/Canvas";
import { Inspector } from "../components/studio/Inspector";
import { Palette } from "../components/studio/Palette";
import { useLayoutEditor } from "../components/studio/use-layout-editor";
import { SECTION_BY_TYPE } from "../components/studio/section-catalogue";
import { isUntouchedStarter } from "../components/studio/starter";

/**
 * The storefront studio: the merchant's own page editor.
 *
 * Three panes — elements and page order on the left, a live preview in the middle, the inspector
 * on the right — over one validated layout document. Edits are local and instant; Save is the
 * only thing that talks to the server, so "Saved" always means the API has it.
 */

type Loaded = {
  store: PublicStore;
  layout: StoreLayout;
  products: Product[];
  categories: { name: string; count: number }[];
};

type LoadState =
  | { status: "signed-out" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: Loaded };

export function StudioPage() {
  const token = useMemo(() => getMerchantToken(), []);
  const [state, setState] = useState<LoadState>(token ? { status: "loading" } : { status: "signed-out" });

  const load = useCallback(async () => {
    if (!token) {
      setState({ status: "signed-out" });
      return;
    }
    setState({ status: "loading" });
    try {
      const [settings, layout] = await Promise.all([getMerchantSettings(token), getMerchantLayout(token)]);
      let products: Product[] = [];
      let categories: { name: string; count: number }[] = [];
      try {
        const shelf = await listStoreProducts(settings.store.slug);
        products = shelf.products;
        categories = shelf.categories;
      } catch {
        // A shop with no shelf yet is still editable; the preview shows an empty catalogue.
      }
      const store: PublicStore = {
        slug: settings.store.slug,
        name: settings.store.name,
        tagline: settings.store.tagline,
        description: settings.store.description,
        themeColor: settings.store.themeColor,
        currency: settings.store.currency,
        code: settings.store.code,
      };
      setState({ status: "ready", data: { store, layout, products, categories } });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setState({ status: "signed-out" });
        return;
      }
      setState({ status: "error", message: errorMessage(error) });
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.status === "signed-out") return <StudioLocked />;

  if (state.status === "loading") {
    return (
      <div className="studio studio-boot">
        <p className="studio-boot-text" role="status">
          Opening your studio…
        </p>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="studio studio-boot">
        <div className="studio-boot-card">
          <h1 className="studio-boot-title">We couldn't open the studio</h1>
          <p className="studio-boot-body">{state.message}</p>
          <div className="studio-boot-actions">
            <button type="button" className="st-btn st-btn-primary" onClick={() => void load()}>
              Try again
            </button>
            <Link to="/merchant" className="st-btn">
              Back to the workshop
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <StudioWorkspace token={token as string} data={state.data} />;
}

function StudioLocked() {
  return (
    <div className="studio studio-boot">
      <div className="studio-boot-card">
        <p className="st-eyebrow">Storefront studio</p>
        <h1 className="studio-boot-title">Sign in to build your page.</h1>
        <p className="studio-boot-body">
          Every page belongs to one shop and one merchant. Open your workshop to sign in, then come back to the
          studio.
        </p>
        <div className="studio-boot-actions">
          <Link to="/merchant" className="st-btn st-btn-primary">
            Open the workshop
          </Link>
          <Link to="/sell" className="st-btn">
            Open a shop instead
          </Link>
        </div>
      </div>
    </div>
  );
}

type SaveState = { status: "idle" | "saving" | "saved" | "error"; message?: string };

function StudioWorkspace({ token, data }: { token: string; data: Loaded }) {
  // A shop that has never saved a page arrives on the starter document. The studio shows it as a
  // blank canvas instead: the merchant builds their own page rather than inheriting a template.
  const starter = useMemo(() => isUntouchedStarter(data.layout), [data.layout]);
  const editor = useLayoutEditor(useMemo(() => (starter ? { ...data.layout, sections: [] } : data.layout), [starter, data.layout]));
  const [device, setDevice] = useState<DeviceWidth>("desktop");
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const [showClear, setShowClear] = useState(false);
  const editorRef = useRef(editor);
  editorRef.current = editor;

  const onSave = useCallback(async () => {
    setSave({ status: "saving" });
    try {
      const saved = await saveMerchantLayout(token, editorRef.current.layout);
      editorRef.current.markSaved(saved);
      setSave({ status: "saved" });
    } catch (error) {
      const count = error instanceof ApiError && error.fieldErrors ? Object.keys(error.fieldErrors).length : 0;
      setSave({
        status: "error",
        message: count > 1 ? `${errorMessage(error)} ${count} fields need a look.` : errorMessage(error),
      });
    }
  }, [token]);

  // Keyboard: undo/redo/save while typing is left to the field's own handler.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);
      const mod = event.metaKey || event.ctrlKey;

      if (mod && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void onSave();
        return;
      }
      if (typing) {
        if (event.key === "Escape") (target as HTMLElement).blur();
        return;
      }
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) editorRef.current.redo();
        else editorRef.current.undo();
        return;
      }
      if (event.key === "Escape") {
        editorRef.current.select(null);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && editorRef.current.selectedId) {
        event.preventDefault();
        editorRef.current.removeSection(editorRef.current.selectedId);
        return;
      }
      if ((event.key === "ArrowUp" || event.key === "ArrowDown") && event.altKey && editorRef.current.selectedId) {
        event.preventDefault();
        editorRef.current.moveSection(editorRef.current.selectedId, event.key === "ArrowUp" ? -1 : 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSave]);

  // A refresh with unsaved work should ask first.
  useEffect(() => {
    if (!editor.dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editor.dirty]);

  const total = editor.layout.sections.length;
  const sectionCount = `${total} ${total === 1 ? "section" : "sections"}`;
  const status = save.status === "saving" ? "Saving…" : editor.dirty ? "Unsaved changes" : save.status === "error" ? "Not saved" : "Saved";

  return (
    <div className="studio">
      <header className="st-top">
        <div className="st-top-left">
          <Link to="/merchant" className="st-brand" aria-label="Back to the workshop">
            <span className="st-brand-mark" aria-hidden="true" />
            <span className="st-brand-name">Studio</span>
          </Link>
          <div className="st-page">
            <p className="st-page-name">{data.store.name}</p>
            <p className={`st-save st-save-${save.status}`} role="status" aria-live="polite">
              {status}
            </p>
          </div>
        </div>

        <div className="st-devices" role="group" aria-label="Preview width">
          {(["desktop", "tablet", "mobile"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={`st-device${device === option ? " is-active" : ""}`}
              aria-pressed={device === option}
              onClick={() => setDevice(option)}
            >
              {option === "desktop" ? "Desktop" : option === "tablet" ? "Tablet" : "Mobile"}
            </button>
          ))}
        </div>

        <div className="st-top-right">
          <button type="button" className="st-btn" onClick={editor.undo} disabled={!editor.canUndo} aria-label="Undo">
            Undo
          </button>
          <button type="button" className="st-btn" onClick={editor.redo} disabled={!editor.canRedo} aria-label="Redo">
            Redo
          </button>
          <button type="button" className="st-btn" onClick={() => setShowClear((open) => !open)} aria-expanded={showClear}>
            Clear page
          </button>
          <Link to={`/${data.store.slug}`} className="st-btn">
            View shop
          </Link>
          <button
            type="button"
            className="st-btn st-btn-primary"
            onClick={() => void onSave()}
            disabled={save.status === "saving" || editor.layout.sections.length === 0}
            title={editor.layout.sections.length === 0 ? "Add a section before saving" : undefined}
          >
            Save page
          </button>
        </div>
      </header>

      {save.status === "error" && save.message ? (
        <div className="st-banner" role="alert">
          <p className="st-banner-text">{save.message}</p>
          <button type="button" className="st-banner-close" onClick={() => setSave({ status: "idle" })}>
            Dismiss
          </button>
        </div>
      ) : null}

      {showClear ? (
        <div className="st-confirm" role="dialog" aria-modal="false" aria-labelledby="st-clear-title">
          <p className="st-confirm-title" id="st-clear-title">
            Start from scratch?
          </p>
          <p className="st-confirm-body">
            This removes every section so you can build the page yourself. Nothing is saved until you press Save
            page, and Undo brings it back.
          </p>
          <div className="st-confirm-actions">
            <button
              type="button"
              className="st-btn st-btn-danger"
              onClick={() => {
                editor.replaceLayout({ ...editor.layout, sections: [] });
                setShowClear(false);
              }}
            >
              Clear every section
            </button>
            <button type="button" className="st-btn" onClick={() => setShowClear(false)}>
              Keep my page
            </button>
          </div>
        </div>
      ) : null}

      <div className="st-body">
        <aside className="st-left" aria-label="Elements and page order">
          <Palette editor={editor} />
        </aside>

        <main className="st-stage">
          <Canvas
            editor={editor}
            store={data.store}
            products={data.products}
            categories={data.categories}
            device={device}
          />
          {editor.selected ? (
            <p className="st-statusline">
              Editing <strong>{SECTION_BY_TYPE[editor.selected.type]?.label ?? editor.selected.type}</strong>
              <span aria-hidden="true"> · </span>
              {sectionCount}
            </p>
          ) : (
            <p className="st-statusline">{sectionCount}</p>
          )}
        </main>

        <aside className="st-right" aria-label="Section settings">
          <Inspector editor={editor} />
        </aside>
      </div>
    </div>
  );
}
