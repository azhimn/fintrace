"use client";

import { DragDropProvider } from "@dnd-kit/react";
import { useState } from "react";
import { reorder } from "@/app/(app)/actions";
import { moved, movedToEnd, Order } from "@/components/settings/lists";
import { useAction } from "@/components/shell/action";
import { Section } from "@/components/shell/bits";
import { SortableRow, useDragOrder } from "@/components/shell/sortable";
import { cn } from "@/lib/utils";

type Row = { id: string; name: string; content: React.ReactNode };

/**
 * An Overview list that can be put in order right there: Arrange shows a drag handle and ⤒↑↓⤓ on each row. It saves the
 * same order as Settings, so hidden rows (archived Funds, empty Budgets) keep their places around it.
 */
export function ArrangeSection({
  title,
  list,
  order,
  rows,
  rowClass,
  empty,
}: {
  title: string;
  list: "accounts" | "envelopes";
  /** Every id of the list in its stored order, hidden ones too. */
  order: string[];
  rows: Row[];
  rowClass: string;
  empty: React.ReactNode;
}) {
  const [arranging, setArranging] = useState(false);
  const { run, pending, alert, setError } = useAction();
  const shown = new Set(rows.map((r) => r.id));
  const all = order.map((id) => ({ id }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const drag = useDragOrder(
    rows.map((r) => r.id),
    async (next) => {
      // Shown rows take the dragged order in the slots they held, so hidden rows stay put.
      let i = 0;
      const error = await reorder(list, order.map((id) => (shown.has(id) ? next[i++] : id))).catch(() => "You're offline. Try again once you're back online.");
      setError(error);
      return !error;
    },
  );
  return (
    <Section
      title={title}
      action={
        rows.length > 1 && (
          <button
            type="button"
            aria-pressed={arranging}
            onClick={() => setArranging((a) => !a)}
            className={cn("-my-2 h-9 rounded-button px-3 text-sm hover:bg-accent", arranging ? "bg-foreground text-window hover:bg-foreground" : "text-muted-foreground")}
          >
            {arranging ? "Done" : "Arrange"}
          </button>
        )
      }
    >
      {rows.length === 0 ? (
        empty
      ) : (
        <DragDropProvider {...drag.events}>
          <ul className={cn("rounded-panel bg-panel", pending && "opacity-70")}>
            {(arranging ? drag.order.map((id) => byId.get(id)!) : rows).map((r, index) =>
              arranging ? (
                <SortableRow key={r.id} id={r.id} index={index} name={r.name}>
                  {({ ref, handle, dragging }) => (
                    <li ref={ref} className={cn(rowClass, "flex items-center gap-1 py-1 pr-1 pl-1", dragging && "relative z-10 bg-panel shadow-lg")}>
                      {handle}
                      <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{r.name}</span>
                      <Order
                        name={r.name}
                        up={moved(all, r.id, -1, (x) => shown.has(x.id))}
                        down={moved(all, r.id, 1, (x) => shown.has(x.id))}
                        top={movedToEnd(all, r.id, "top", (x) => shown.has(x.id))}
                        bottom={movedToEnd(all, r.id, "bottom", (x) => shown.has(x.id))}
                        run={(ids) => !pending && run(() => reorder(list, ids))}
                      />
                    </li>
                  )}
                </SortableRow>
              ) : (
                <li key={r.id} className={rowClass}>
                  {r.content}
                </li>
              ),
            )}
          </ul>
        </DragDropProvider>
      )}
      {alert}
    </Section>
  );
}
