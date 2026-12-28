"use client";

import { RestrictToVerticalAxis } from "@dnd-kit/abstract/modifiers";
import { move } from "@dnd-kit/helpers";
import { DragDropProvider, KeyboardSensor, PointerSensor } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { DotsSixVerticalIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Drag to reorder `ids`, by the handle only so the page still scrolls. Spread the result's
 * `events` on <DragDropProvider>. The new order shows at
 * once and `save` gets it on drop; a failed save puts it back.
 */
export function useDragOrder(ids: string[], save: (next: string[]) => Promise<boolean>) {
  const key = ids.join();
  const [draft, setDraft] = useState<string[] | null>(null);
  // Any new order from the server replaces the draft, so it can't outlive the save.
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setDraft(null);
  }
  const order = draft ?? ids;
  const onBeforeDragStart: Events["onBeforeDragStart"] = (event) => {
    // dnd-kit lifts a table row a frame before it copies the column widths, so pin them first.
    const row = event.operation.source?.element;
    if (row instanceof HTMLTableRowElement) for (const cell of row.cells) cell.style.width = `${cell.getBoundingClientRect().width}px`;
  };
  const onDragEnd: Events["onDragEnd"] = (event) => {
    const row = event.operation.source?.element;
    if (row instanceof HTMLTableRowElement) unpin(row);
    if (event.canceled) return;
    const next = move(order, event);
    if (next.every((id, i) => id === order[i])) return;
    setDraft(next);
    save(next).then((ok) => !ok && setDraft(null));
  };
  return { order, events: { onBeforeDragStart, onDragEnd, sensors } };
}

type Events = React.ComponentProps<typeof DragDropProvider>;

// No hold before a touch drag (dnd-kit waits 250ms by default): the grip is touch-none, so it never
// scrolls the page, and a real thumb that moves within the wait cancels the drag.
const sensors = [PointerSensor.configure({ activationConstraints: () => undefined }), KeyboardSensor];

/** Clears the pinned widths once dnd-kit has put the row back (it drops the popover, then restores widths in a timeout). */
function unpin(row: HTMLTableRowElement) {
  const clear = () => {
    if (row.hasAttribute("popover")) return requestAnimationFrame(clear);
    setTimeout(() => {
      for (const cell of row.cells) cell.style.width = "";
    }, 0);
  };
  clear();
}

/** One draggable row: put `ref` on the row and `handle` where the grip should be. */
export function SortableRow({
  id,
  index,
  name,
  children,
}: {
  id: string;
  index: number;
  name: string;
  children: (row: { ref: (el: Element | null) => void; handle: React.ReactNode; dragging: boolean }) => React.ReactNode;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id, index, modifiers: [RestrictToVerticalAxis] });
  const handle = (
    <button
      type="button"
      ref={handleRef}
      aria-label={`Drag ${name}`}
      className={cn(
        "flex size-11 shrink-0 cursor-grab touch-none items-center select-none [-webkit-touch-callout:none] justify-center rounded-button text-quiet-control hover:bg-accent hover:text-foreground",
        isDragging && "cursor-grabbing",
      )}
    >
      <DotsSixVerticalIcon weight="bold" className="size-5" />
    </button>
  );
  return children({ ref, handle, dragging: isDragging });
}
