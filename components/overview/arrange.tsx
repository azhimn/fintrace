"use client";

import { useState } from "react";
import { reorder } from "@/app/(app)/actions";
import { moved, movedToEnd, Order } from "@/components/settings/lists";
import { useAction } from "@/components/shell/action";
import { Section } from "@/components/shell/bits";
import { cn } from "@/lib/utils";

type Row = { id: string; name: string; content: React.ReactNode };

/**
 * An Overview list that can be put in order right there: Arrange shows ↑/↓ on each row. It saves the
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
  const { run, pending, alert } = useAction();
  const shown = new Set(rows.map((r) => r.id));
  const all = order.map((id) => ({ id }));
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
        <ul className={cn("rounded-panel bg-panel", pending && "opacity-70")}>
          {rows.map((r) => (
            <li key={r.id} className={cn(rowClass, arranging && "flex items-center gap-2 py-1 pr-1")}>
              {arranging ? (
                <>
                  <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{r.name}</span>
                  <Order
                    name={r.name}
                    up={moved(all, r.id, -1, (x) => shown.has(x.id))}
                    down={moved(all, r.id, 1, (x) => shown.has(x.id))}
                    top={movedToEnd(all, r.id, "top", (x) => shown.has(x.id))}
                    bottom={movedToEnd(all, r.id, "bottom", (x) => shown.has(x.id))}
                    run={(ids) => !pending && run(() => reorder(list, ids))}
                  />
                </>
              ) : (
                r.content
              )}
            </li>
          ))}
        </ul>
      )}
      {alert}
    </Section>
  );
}
