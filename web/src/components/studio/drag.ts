import type { DragEvent } from "react";

/**
 * Drag-and-drop plumbing shared by the palette, the page outline and the canvas.
 *
 * The browser hides a drag's data during `dragover`, so a drop target cannot ask what is being
 * carried at the moment it needs to draw its insertion line. One module-level payload solves
 * that: `beginDrag` records it, `endDrag` clears it, and every target reads the same value the
 * source announced. Only ever one drag runs at a time, so a single slot is enough.
 *
 * Keyboard editing never depends on this file: every drag also has a button, so a merchant
 * without a pointer can still add, move, duplicate and remove sections.
 */

export type DragPayload =
  /** A new element dragged out of the palette. */
  | { kind: "new"; type: string }
  /** An existing section dragged from the canvas or the page outline. */
  | { kind: "move"; id: string };

let payload: DragPayload | null = null;

/** Where a drop would land relative to the section under the pointer. */
export type DropSide = "before" | "after";

export function beginDrag(event: DragEvent, next: DragPayload): void {
  payload = next;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = next.kind === "new" ? "copy" : "move";
    // Firefox needs some data set or the drag never starts. The value itself is never read.
    event.dataTransfer.setData("text/plain", next.kind === "new" ? next.type : next.id);
  }
}

export function endDrag(): void {
  payload = null;
}

/** The payload of the drag in flight, or null when nothing is being dragged. */
export function activeDrag(): DragPayload | null {
  return payload;
}

/** Which half of a drop target the pointer is over. */
export function dropSideFor(event: DragEvent<HTMLElement>): DropSide {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY > rect.top + rect.height / 2 ? "after" : "before";
}

/** True when the pointer has actually left the target, not just entered a child of it. */
export function leftTarget(event: DragEvent<HTMLElement>): boolean {
  const next = event.relatedTarget as Node | null;
  return !next || !event.currentTarget.contains(next);
}

/**
 * The index a dragged section should end up at. `overIndex` is the position of the section being
 * hovered in the list as it stands *with* the dragged section still in it, so a downward move
 * loses one slot once the drag is lifted out.
 */
export function landingIndex(fromIndex: number, overIndex: number, side: DropSide): number {
  const target = side === "after" ? overIndex + 1 : overIndex;
  return fromIndex < target ? target - 1 : target;
}
