import { useState, type DragEvent } from "react";
import type { Product, PublicStore } from "../../lib/types";
import { StorefrontRenderer, type SectionEditor } from "../storefront/StorefrontRenderer";
import type { LayoutEditor } from "./use-layout-editor";
import { activeDrag, beginDrag, dropSideFor, endDrag, landingIndex, leftTarget, type DropSide } from "./drag";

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

  const hasVisibleSections = editor.layout.sections.some((section) => section.visible);

  const dragStart = (id: string, event: DragEvent<HTMLElement>) => {
    setDraggingId(id);
    beginDrag(event, { kind: "move", id });
  };

  const dragEnd = () => {
    setDraggingId(null);
    setOver(null);
    setEmptyOver(false);
    endDrag();
  };

  const dragOver = (id: string, event: DragEvent<HTMLElement>) => {
    const payload = activeDrag();
    if (!payload) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = payload.kind === "new" ? "copy" : "move";
    const side = dropSideFor(event);
    setOver((current) => (current && current.id === id && current.side === side ? current : { id, side }));
  };

  const dragLeave = (id: string, event: DragEvent<HTMLElement>) => {
    if (!leftTarget(event)) return;
    setOver((current) => (current && current.id === id ? null : current));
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
  };

  const onEmptyLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!leftTarget(event)) return;
    setEmptyOver(false);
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
              <p className="st-canvas-empty-title">
                <strong>This page is blank</strong>
              </p>
              <p className="st-canvas-empty-body">
                Drag an element from the left and drop it here, or click one to add it. Nothing is pre-made — the
                page is yours.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
