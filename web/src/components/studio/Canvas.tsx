import { useEffect, useState, type DragEvent } from "react";
import type { Product, PublicStore } from "../../lib/types";
import { StorefrontRenderer, type SectionEditor } from "../storefront/StorefrontRenderer";
import { StoreChromeView } from "../StoreChromeView";
import type { LayoutEditor } from "./use-layout-editor";
import { activeDrag, beginDrag, dropSideFor, endDrag, landingIndex, leftTarget, type DropSide } from "./drag";
import { SECTION_BY_TYPE } from "./section-catalogue";
import { SectionThumb } from "./SectionThumb";

/**
 * The studio's centre canvas: a live preview of the merchant's page and the surface everything
 * is dragged onto.
 *
 * The preview is the same renderer the public storefront uses, in `preview` mode, so links are
 * inert here and clicking a section selects it for the inspector. Drop targets live here rather
 * than in the renderer: the canvas is the only thing that knows where a section should land.
 *
 * Drag state is deliberately local. A drag is a moment, not a document change, so it never
 * enters the layout's undo history — only the drop does, through the editor.
 */

export type DeviceWidth = "desktop" | "tablet" | "mobile";

type Over = { id: string; side: DropSide };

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
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const [emptyOver, setEmptyOver] = useState(false);
  // What would land where the pointer is. A type and a screen position, nothing else: the
  // preview is a moment during a drag, never part of the document.
  const [placement, setPlacement] = useState<{ type: string; x: number; y: number } | null>(null);

  const hasVisibleSections = editor.layout.sections.some((section) => section.visible);

  // A drag can end anywhere — released over the palette, over the inspector, outside the window.
  // Whatever the surface, the preview and the insertion line belong to a drag that is no longer
  // happening, so they are cleared from one place rather than from every exit.
  useEffect(() => {
    const clear = () => {
      setPlacement(null);
      setOver(null);
      setEmptyOver(false);
      setDraggingId(null);
      endDrag();
    };
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
    };
  }, []);

  const dragStart = (id: string, event: DragEvent<HTMLElement>) => {
    setDraggingId(id);
    beginDrag(event, { kind: "move", id });
  };

  const dragEnd = () => {
    setDraggingId(null);
    setOver(null);
    setEmptyOver(false);
    setPlacement(null);
    endDrag();
  };

  const dragOver = (id: string, event: DragEvent<HTMLElement>) => {
    const payload = activeDrag();
    if (!payload) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = payload.kind === "new" ? "copy" : "move";
    const side = dropSideFor(event);
    setOver((current) => (current && current.id === id && current.side === side ? current : { id, side }));
    if (payload.kind === "new") {
      const rect = event.currentTarget.getBoundingClientRect();
      const y = side === "before" ? rect.top : rect.bottom;
      setPlacement({ type: payload.type, x: rect.left + rect.width / 2, y });
    } else {
      setPlacement(null);
    }
  };

  const dragLeave = (id: string, event: DragEvent<HTMLElement>) => {
    if (!leftTarget(event)) return;
    setOver((current) => (current && current.id === id ? null : current));
    setPlacement(null);
  };

  const drop = (id: string, event: DragEvent<HTMLElement>) => {
    const payload = activeDrag();
    if (!payload) return;
    event.preventDefault();
    const side = dropSideFor(event);
    const sections = editor.layout.sections;
    const overIndex = sections.findIndex((section) => section.id === id);
    if (overIndex < 0) {
      dragEnd();
      return;
    }
    if (payload.kind === "new") {
      editor.addSectionAt(payload.type, side === "after" ? overIndex + 1 : overIndex);
    } else {
      const from = sections.findIndex((section) => section.id === payload.id);
      if (from >= 0) editor.moveSectionTo(payload.id, landingIndex(from, overIndex, side));
    }
    dragEnd();
  };

  const sectionEditor: SectionEditor = {
    selectedId: editor.selectedId,
    select: editor.select,
    move: editor.moveSection,
    duplicate: editor.duplicateSection,
    remove: editor.removeSection,
    dragStart,
    dragEnd,
    dragOver,
    dragLeave,
    drop,
    dropSide: (id: string) => (over && over.id === id ? over.side : null),
    draggingId,
  };

  const onEmptyOver = (event: DragEvent<HTMLDivElement>) => {
    const payload = activeDrag();
    if (!payload) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = payload.kind === "new" ? "copy" : "move";
    setEmptyOver(true);
    if (payload.kind === "new") {
      const rect = event.currentTarget.getBoundingClientRect();
      setPlacement({ type: payload.type, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    }
  };

  const onEmptyLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!leftTarget(event)) return;
    setEmptyOver(false);
    setPlacement(null);
  };

  const onEmptyDrop = (event: DragEvent<HTMLDivElement>) => {
    const payload = activeDrag();
    if (!payload) return;
    event.preventDefault();
    if (payload.kind === "new") editor.addSectionAt(payload.type, editor.layout.sections.length);
    dragEnd();
  };

  return (
    <div className={`st-canvas st-canvas-${device}`}>
      <div className="st-canvas-frame">
        {device === "desktop" ? null : (
          <span className="st-canvas-badge" aria-hidden="true">
            {device === "tablet" ? "Tablet" : "Mobile"}
          </span>
        )}
        <div role="region" aria-label="Page preview">
          <StoreChromeView
            slug={store.slug}
            store={store}
            chrome={editor.layout.chrome}
            itemCount={0}
            mode={editor.layout.theme.mode}
            accent={editor.layout.theme.accent || store.themeColor}
            preview
          >
            {hasVisibleSections ? (
              <StorefrontRenderer
                layout={editor.layout}
                store={store}
                products={products}
                categories={categories}
                mode="preview"
                editor={sectionEditor}
                onNavigate={() => undefined}
              />
            ) : (
              <div
                className={`st-canvas-empty${emptyOver ? " is-drop" : ""}`}
                onDragOver={onEmptyOver}
                onDragLeave={onEmptyLeave}
                onDrop={onEmptyDrop}
              >
                <div className="st-canvas-empty-content">
                  <span className="st-canvas-empty-mark" aria-hidden="true">+</span>
                  <p className="st-canvas-empty-title">Build your storefront</p>
                  <p className="st-canvas-empty-copy">Start with a hero, tell your story, or show your products. You can change everything later.</p>
                  <div className="st-canvas-empty-actions">
                    <button type="button" className="st-btn st-btn-primary" onClick={() => editor.addSection("hero")}>Add hero</button>
                    <button type="button" className="st-btn" onClick={() => editor.addSection("catalogue")}>Add product catalogue</button>
                    <button type="button" className="st-btn" onClick={() => editor.addSection("richText")}>Add a story</button>
                  </div>
                  <p className="st-canvas-empty-hint">Or choose any element from the left panel.</p>
                </div>
              </div>
            )}
          </StoreChromeView>
        </div>
      </div>
      {placement ? <PlacementPreview placement={placement} /> : null}
    </div>
  );
}

/**
 * The card that follows the pointer while an element is dragged onto the page.
 *
 * It shows the section's own shape at the exact line it would land on, so the drop is decided
 * from what will appear rather than from a label, and it never takes pointer events: the drag
 * has to keep reaching the surface underneath it.
 */
function PlacementPreview({ placement }: { placement: { type: string; x: number; y: number } }) {
  const definition = SECTION_BY_TYPE[placement.type];
  if (!definition) return null;
  const width = 208;
  const x = Math.min(Math.max(placement.x, width / 2 + 12), window.innerWidth - width / 2 - 12);
  return (
    <div
      className="st-placement"
      aria-hidden="true"
      style={{ top: placement.y, left: x, width }}
    >
      <span className="st-placement-thumb">
        <SectionThumb type={placement.type} />
      </span>
      <span className="st-placement-text">
        <strong>{definition.label}</strong>
        <span>Drop to place here</span>
      </span>
    </div>
  );
}
