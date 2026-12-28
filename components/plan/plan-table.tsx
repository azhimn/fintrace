"use client";

import { DotsThreeIcon, ListPlusIcon } from "@phosphor-icons/react";
import { Menu } from "@base-ui/react/menu";
import { DragDropProvider } from "@dnd-kit/react";
import { useState } from "react";
import { copyPreviousPlan, deletePlanItem, reorderPlan, savePlanItem } from "@/app/(app)/actions";
import type { PlanInput } from "@/components/record/record-form";
import { menuPopup } from "@/components/shell/action";
import { useRecord } from "@/components/record/record-provider";
import { toasts } from "@/components/record/toast";
import { moved, movedToEnd, Order } from "@/components/settings/lists";
import { Empty, Section } from "@/components/shell/bits";
import { SortableRow, useDragOrder } from "@/components/shell/sortable";
import { Labelled, type Look, TypeBadge } from "@/components/transactions/transaction-list";
import { Button } from "@/components/ui/button";
import { formatDate, formatMoney } from "@/lib/format";
import type { RecordType } from "@/lib/record";
import { cn } from "@/lib/utils";

export type PlanRow = {
  input: PlanInput & { id: string; item: string; type: RecordType };
  meta: string;
  budget: (Look & { name: string }) | null;
  planned: number;
  actual: number;
  variance: number;
  expected: number;
  spends: boolean;
  /** The wish's price now, when it no longer matches this plan item. */
  wishPrice?: { amount: number; quantity: string; discount: number; total: number };
};

type Cycle = { id: string; startDate: string; endDate: string; closed: boolean; hasPrevious: boolean };

const Figure = ({ value, muted }: { value: number; muted?: boolean }) => (
  <span className={cn("figure", value < 0 ? "text-destructive" : muted && "text-muted-foreground")}>{formatMoney(value)}</span>
);

/** The cycle's plan with running Expected Funds and plan vs actual. Rows record, edit and delete from ⋯. */
export function PlanTable({ rows, cycle, recordDate }: { rows: PlanRow[]; cycle: Cycle; recordDate: string }) {
  const { open } = useRecord();
  const [copying, setCopying] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [busy, setBusy] = useState(false);
  const plan = { cycleId: cycle.id, cycleStart: cycle.startDate };

  const actions = {
    record: (row: PlanRow) =>
      open({ initial: { ...row.input, id: crypto.randomUUID(), date: recordDate, planItemId: row.input.id, frequency: undefined } }),
    edit: (row: PlanRow) => open({ initial: row.input, mode: "edit", plan }),
    async reprice(row: PlanRow) {
      if (!row.wishPrice) return;
      const { amount, quantity, discount } = row.wishPrice;
      const result = await savePlanItem(cycle.id, { ...row.input, amount, quantity, discount }, "edit");
      toasts.add({ title: result.ok ? `${row.input.item} now uses the wish's price` : "Couldn't update that", timeout: 4000 });
    },
    async remove(row: PlanRow) {
      const removed = await deletePlanItem(row.input.id);
      if (!removed) return toasts.add({ title: "Couldn't delete that", description: "The cycle may be closed.", timeout: 5000 });
      const id = toasts.add({
        title: `Deleted ${row.input.item} from the plan`,
        timeout: 6000,
        actionProps: {
          children: "Undo",
          async onClick() {
            toasts.close(id);
            const result = await savePlanItem(cycle.id, { ...row.input, sortNo: removed.sortNo });
            toasts.add({ title: result.ok ? `${row.input.item} is back` : "Couldn't undo that", timeout: 3000 });
          },
        },
      });
    },
  };

  const ids = rows.map((r) => r.input.id);
  async function order(next: string[], done?: string) {
    setBusy(true);
    try {
      const error = await reorderPlan(cycle.id, next).catch(() => "You're offline. Try again once you're back online.");
      if (error || done) toasts.add({ title: error ?? done!, timeout: 4000 });
      return !error;
    } finally {
      setBusy(false);
    }
  }
  const all = ids.map((id) => ({ id }));
  const drag = useDragOrder(ids, (next) => order(next));
  const byId = new Map(rows.map((r) => [r.input.id, r]));
  const shownRows = arranging ? drag.order.map((id) => byId.get(id)!) : rows;
  /** ⤒ ↑ ↓ ⤓ for one row while arranging; each tap saves and Funds after follows. */
  const arrange = (row: PlanRow) => (
    <Order
      name={row.input.item}
      top={movedToEnd(all, row.input.id, "top")}
      up={moved(all, row.input.id, -1)}
      down={moved(all, row.input.id, 1)}
      bottom={movedToEnd(all, row.input.id, "bottom")}
      run={(next) => !busy && order(next)}
    />
  );
  const move = (row: PlanRow, step: -1 | 1) => {
    const at = ids.indexOf(row.input.id);
    const next = [...ids];
    [next[at], next[at + step]] = [next[at + step], next[at]];
    return order(next);
  };
  // Dated items by date, undated ones last; ties keep their current order.
  const byDate = [...rows]
    .map((r, i) => ({ id: r.input.id, date: r.input.date ?? "9999-12-31", i }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.i - b.i)
    .map((r) => r.id);
  const sorted = byDate.every((id, i) => id === ids[i]);

  async function copy() {
    setCopying(true);
    try {
      const error = await copyPreviousPlan(cycle.id);
      toasts.add({ title: error ?? "Copied the last cycle's plan", timeout: 4000 });
    } finally {
      setCopying(false);
    }
  }

  const tools = !cycle.closed && (
    <div className="flex flex-wrap gap-2">
      <Button size="lg" onClick={() => open({ plan })} className="h-11 gap-2 px-4 text-[0.9375rem]">
        <ListPlusIcon weight="fill" aria-hidden className="size-5" />
        <span>Add item</span>
      </Button>
      {rows.length > 1 && (
        <Button
          size="lg"
          variant="outline"
          disabled={sorted}
          onClick={() => order(byDate, "Sorted by date. Funds after follows it")}
          className="h-11 text-[0.9375rem]"
        >
          {sorted ? "In date order" : "Sort by date"}
        </Button>
      )}
      {cycle.hasPrevious && (
        <Button size="lg" variant="outline" disabled={copying} onClick={copy} className="h-11 text-[0.9375rem]">
          Copy from previous cycle
        </Button>
      )}
    </div>
  );

  if (rows.length === 0) {
    return (
      <Section title="Plan items">
      <div className="flex flex-col gap-3">
        <Empty>
          {cycle.closed
            ? "This cycle had no plan."
            : "No plan for this cycle yet. Add your salary and the bills you expect, or copy the last cycle's plan and adjust it."}
        </Empty>
        {tools}
      </div>
      </Section>
    );
  }

  const moves = (row: PlanRow) => {
    const id = row.input.id;
    const at = ids.indexOf(id);
    const rest = ids.filter((x) => x !== id);
    return {
      top: at > 1 ? () => order([id, ...rest]) : null,
      up: at > 0 ? () => move(row, -1) : null,
      down: at < ids.length - 1 ? () => move(row, 1) : null,
      bottom: at < ids.length - 2 ? () => order([...rest, id]) : null,
    };
  };

  // Beside the title, like Arrange on the Overview.
  const toggle = !cycle.closed && rows.length > 1 && (
    <button
      type="button"
      aria-pressed={arranging}
      onClick={() => setArranging((a) => !a)}
      className={cn("-my-2 h-9 rounded-button px-3 text-sm hover:bg-accent", arranging ? "bg-foreground text-window hover:bg-foreground" : "text-muted-foreground")}
    >
      {arranging ? "Done" : "Arrange"}
    </button>
  );

  return (
    <Section title="Plan items" action={toggle}>
    <div className="flex flex-col gap-3">
      <ul className={cn("overflow-hidden rounded-panel bg-panel lg:hidden", busy && "opacity-70")}>
        {arranging && (
          <DragDropProvider {...drag.events}>
            {shownRows.map((row, index) => (
              <SortableRow key={row.input.id} id={row.input.id} index={index} name={row.input.item}>
                {({ ref, handle, dragging }) => (
                  <li ref={ref} className={cn("flex items-center gap-1 border-t border-divider py-2 pr-1 pl-1 first:border-t-0", dragging && "relative z-10 bg-panel shadow-lg")}>
                    {handle}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.9375rem]">{row.input.item}</span>
                      <span className="mt-px block truncate text-xs text-muted-foreground">
                        {[row.input.date && formatDate(row.input.date), formatMoney(row.planned)].filter(Boolean).join(" · ")}
                      </span>
                      <span className="mt-px block text-xs text-muted-foreground">
                        Funds after <Figure value={row.expected} muted />
                      </span>
                    </span>
                    {arrange(row)}
                  </li>
                )}
              </SortableRow>
            ))}
          </DragDropProvider>
        )}
        {!arranging && rows.map((row) => (
          <li key={row.input.id} className="flex items-center border-t border-divider first:border-t-0">
            <button
              type="button"
              disabled={cycle.closed}
              onClick={() => actions.edit(row)}
              className="flex min-w-0 flex-1 items-start justify-between gap-3 rounded-panel py-3 pl-4 text-left disabled:cursor-default"
            >
              <span className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5">
                  <TypeBadge type={row.input.type} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[0.9375rem]">{row.input.item}</span>
                  <span className="mt-px block truncate text-xs text-muted-foreground">{row.meta}</span>
                  {row.wishPrice && (
                    <span className="mt-px block truncate text-xs text-destructive">Wish is now {formatMoney(row.wishPrice.total)}. Update it from ⋯</span>
                  )}
                  {row.spends && (
                    <span className={cn("mt-px block text-xs", row.variance < 0 ? "text-destructive" : "text-muted-foreground")}>
                      {formatMoney(row.actual)} of {formatMoney(row.planned)} used
                    </span>
                  )}
                </span>
              </span>
              <span className="text-right">
                <span className="block text-[0.9375rem]">
                  <Figure value={row.planned} />
                </span>
                <span className="mt-px block text-xs whitespace-nowrap text-muted-foreground">
                  Funds after <Figure value={row.expected} muted />
                </span>
              </span>
            </button>
            <RowMenu row={row} closed={cycle.closed} actions={actions} move={moves(row)} />
          </li>
        ))}
      </ul>

      <div className={cn("hidden overflow-x-auto rounded-panel bg-panel lg:block", busy && "opacity-70")}>
        <table className="w-full text-left text-[0.9375rem]">
          <thead className="text-[0.8125rem] text-muted-foreground">
            <tr>
              <th scope="col" className="py-2.5 pl-4 font-medium">Item</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Budget</th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">Planned</th>
              {/* Arranging is about order and Funds after, so Actual and Left step aside for the buttons. */}
              {!arranging && (
                <>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Actual</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Left</th>
                </>
              )}
              <th scope="col" className="px-3 py-2.5 text-right font-medium">Expected Funds</th>
              <th scope="col" className={arranging ? "w-44" : "w-14"}><span className="sr-only">{arranging ? "Order" : "Actions"}</span></th>
            </tr>
          </thead>
          <DragDropProvider {...drag.events}>
          <tbody>
            {shownRows.map((row, index) => (
              <SortableRow key={row.input.id} id={row.input.id} index={index} name={row.input.item}>
                {({ ref, handle, dragging }) => (
              <tr ref={ref} className={cn("border-t border-divider", dragging && "relative z-10 bg-panel shadow-lg")}>
                                    <td className={cn("py-2.5", arranging ? "pl-1" : "pl-4")}>
                  <span className="flex items-center gap-3">
                    {arranging && <span className="-mr-2">{handle}</span>}
                    <TypeBadge type={row.input.type} />
                    <span className="min-w-0">
                      <span className="block truncate">{row.input.item}</span>
                      <span className="block truncate text-xs text-muted-foreground">{row.meta}</span>
                      {row.wishPrice && (
                        <span className="mt-px block truncate text-xs text-destructive">Wish is now {formatMoney(row.wishPrice.total)}. Update it from ⋯</span>
                      )}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2.5">{row.budget && <Labelled look={row.budget}>{row.budget.name}</Labelled>}</td>
                <td className="px-3 py-2.5 text-right">
                  <Figure value={row.planned} />
                </td>
                {!arranging && (
                  <>
                    <td className="px-3 py-2.5 text-right">{row.spends || row.actual ? <Figure value={row.actual} muted /> : null}</td>
                    <td className="px-3 py-2.5 text-right">{row.spends && <Figure value={row.variance} muted />}</td>
                  </>
                )}
                <td className="px-3 py-2.5 text-right">
                  <Figure value={row.expected} />
                </td>
                <td className="pr-1">
                  {arranging ? arrange(row) : <RowMenu row={row} closed={cycle.closed} actions={actions} move={moves(row)} />}
                </td>
              </tr>
                )}
              </SortableRow>
            ))}
          </tbody>
          </DragDropProvider>
        </table>
      </div>
      {tools}
    </div>
    </Section>
  );
}

type Actions = Record<"record" | "edit" | "remove" | "reprice", (row: PlanRow) => unknown>;

type Move = Record<"top" | "up" | "down" | "bottom", (() => unknown) | null>;

function RowMenu({ row, closed, actions, move }: { row: PlanRow; closed: boolean; actions: Actions; move: Move }) {
  if (closed) return <span className="mx-1 block size-11 shrink-0" />;
  const item = "flex h-11 cursor-default items-center rounded-field px-3 text-[0.9375rem] outline-none select-none data-highlighted:bg-field";
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Actions for ${row.input.item}`}
        className="mx-1 flex size-11 shrink-0 items-center justify-center rounded-button text-quiet-control hover:bg-accent hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground"
      >
        <DotsThreeIcon weight="bold" className="size-5" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} className="z-50">
          <Menu.Popup className={menuPopup}>
            <Menu.Item onClick={() => actions.record(row)} className={item}>
              Record it
            </Menu.Item>
            <Menu.Item onClick={() => actions.edit(row)} className={item}>
              Edit
            </Menu.Item>
            {(
              [
                ["top", "Move to top"],
                ["up", "Move up"],
                ["down", "Move down"],
                ["bottom", "Move to bottom"],
              ] as const
            ).map(
              ([key, label]) =>
                move[key] && (
                  <Menu.Item key={key} onClick={move[key]} className={item}>
                    {label}
                  </Menu.Item>
                ),
            )}
            {row.wishPrice && (
              <Menu.Item onClick={() => actions.reprice(row)} className={item}>
                Use the wish&apos;s price ({formatMoney(row.wishPrice.total)})
              </Menu.Item>
            )}
            <Menu.Item onClick={() => actions.remove(row)} className={cn(item, "text-destructive")}>
              Delete
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
