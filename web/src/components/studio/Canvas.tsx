import type { Product, PublicStore } from "../../lib/types";
import { StorefrontRenderer } from "../storefront/StorefrontRenderer";
import type { LayoutEditor } from "./use-layout-editor";

/**
 * The studio's centre canvas: a live preview of the merchant's page.
 *
 * The preview is the same renderer the public storefront uses, in `preview` mode, so links are
 * inert here and clicking a section selects it for the inspector. Nothing in this component
 * fetches or navigates, and it is deliberately not memoised: the editor expects every keystroke
 * to repaint the canvas.
 */

export type DeviceWidth = "desktop" | "tablet" | "mobile";

export function Canvas({
  editor,
  store,
  products,
  categories,
  device,
}: {
  editor: LayoutEditor;
  store: PublicStore;
  products: Product[];
  categories: { name: string; count: number }[];
  device: DeviceWidth;
}) {
  const hasVisibleSections = editor.layout.sections.some((section) => section.visible);

  return (
    <div className={`st-canvas st-canvas-${device}`}>
      <div className="st-canvas-frame">
        {device === "desktop" ? null : (
          <span className="st-canvas-badge" aria-hidden="true">
            {device === "tablet" ? "Tablet" : "Mobile"}
          </span>
        )}
        <div role="region" aria-label="Page preview">
          {hasVisibleSections ? (
            <StorefrontRenderer
              layout={editor.layout}
              store={store}
              products={products}
              categories={categories}
              mode="preview"
              selectedId={editor.selectedId}
              onSelectSection={editor.select}
              onNavigate={() => undefined}
            />
          ) : (
            <div className="st-canvas-empty">
              <p className="st-canvas-empty-title">
                <strong>This page is blank</strong>
              </p>
              <p className="st-canvas-empty-body">
                Add an element from the left to start building. Nothing is pre-made — the page is yours.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
