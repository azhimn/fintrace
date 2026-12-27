"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useId, useState } from "react";
import { deleteRecord, saveRecords } from "@/app/(app)/actions";
import { toasts } from "@/components/record/toast";
import { Button } from "@/components/ui/button";
import { formatAmountInput, formatMoney, parseAmount } from "@/lib/format";
import { cn } from "@/lib/utils";

type Budget = { id: string; name: string; isSystem: boolean; planned: number; allocated: number };
type Props = { budgets: Budget[]; funds: { id: string; name: string }[]; pairs: Record<string, number>; date: string; className?: string };
type Row = { on: boolean; amount: string };

const field = "h-11 w-full min-w-0 rounded-field bg-field px-3 text-base outline-none focus-visible:shadow-[0_0_0_2px_var(--secondary)]";
const gap = (b: Budget) => Math.max(0, b.planned - b.allocated);

/**
 * Allocate several Budgets from one Fund's Unallocated in one save. Budgets short of their plan
 * start ticked with the gap filled in, so pay day is one tap; any row can be unticked or changed.
 */
export function BulkAllocate({ budgets, funds, pairs, date, className }: Props) {
  const unallocated = budgets.find((b) => b.isSystem)?.id ?? "";
  const targets = budgets.filter((b) => !b.isSystem);
  const held = (fund: string) => pairs[`${fund}|${unallocated}`] ?? 0;
  const richest = () => [...funds].sort((a, b) => held(b.id) - held(a.id))[0]?.id ?? "";
  const fresh = () => Object.fromEntries(targets.map((b) => [b.id, { on: gap(b) > 0, amount: gap(b) ? formatAmountInput(String(gap(b))) : "" }]));

  const [open, setOpen] = useState(false);
  const [fund, setFund] = useState("");
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const uid = useId();

  const picked = targets.filter((b) => rows[b.id]?.on);
  const amounts = picked.map((b) => parseAmount(rows[b.id].amount));
  const total = amounts.reduce<number>((s, a) => s + (a ?? 0), 0);
  const over = total > held(fund);

  function start() {
    setFund(richest());
    setRows(fresh());
    setError(null);
    setOpen(true);
  }

  const set = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked.length) return setError("Tick at least one Budget");
    const bad = picked.find((_, i) => !amounts[i] || amounts[i]! <= 0);
    if (bad) return setError(`Enter an amount for ${bad.name}, like 500rb`);
    const inputs = picked.map((b, i) => ({
      id: crypto.randomUUID(),
      item: `Allocate to ${b.name}`,
      type: "transfer" as const,
      sourceAccountId: fund,
      destAccountId: fund,
      sourceEnvelopeId: unallocated,
      destEnvelopeId: b.id,
      amount: amounts[i]!,
      date,
    }));
    setBusy(true);
    try {
      const result = await saveRecords(inputs);
      if (!result.ok) return setError(result.error);
      setOpen(false);
      const id = toasts.add({
        title: `Allocated ${formatMoney(total)} to ${picked.length} ${picked.length === 1 ? "Budget" : "Budgets"}`,
        timeout: 6000,
        actionProps: {
          children: "Undo",
          async onClick() {
            toasts.close(id);
            const removed = await Promise.all(inputs.map((x) => deleteRecord(x.id)));
            toasts.add({ title: removed.every(Boolean) ? "Allocations undone" : "Couldn't undo all of them", timeout: 3000 });
          },
        },
      });
    } catch {
      setError("You're offline. Allocating needs a connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={start} className={className}>
        Fill to plan
      </button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/35 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
          <Dialog.Viewport className="fixed inset-0 z-50 flex items-end justify-center lg:items-center">
            <Dialog.Popup className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-sheet bg-background pb-[env(safe-area-inset-bottom)] outline-none transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full lg:max-w-lg lg:rounded-sheet lg:transition-[opacity,scale] lg:data-ending-style:translate-y-0 lg:data-ending-style:scale-95 lg:data-ending-style:opacity-0 lg:data-starting-style:translate-y-0 lg:data-starting-style:scale-95 lg:data-starting-style:opacity-0">
              <form noValidate onSubmit={submit} className="flex min-h-0 flex-col">
                <div className="bg-kraft px-5 pt-4 pb-4">
                  <div className="flex items-center justify-between">
                    <Dialog.Title className="text-base font-medium">Fill to plan</Dialog.Title>
                    <Dialog.Close className="-mr-3 h-11 rounded-button px-3 text-[0.9375rem] text-kraft-ink hover:bg-kraft-ink/10">Close</Dialog.Close>
                  </div>
                  <Dialog.Description className="mt-1 text-[0.8125rem] text-kraft-ink">
                    Budgets short of their plan are ticked with what they still need. Untick, tick or change any of them.
                  </Dialog.Description>
                  <label className="mt-3 flex flex-col gap-1.5 text-[0.8125rem] font-medium text-kraft-ink">
                    From Unallocated in
                    <select value={fund} onChange={(e) => setFund(e.target.value)} className={cn(field, "bg-window")}>
                      {funds.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} · {formatMoney(held(f.id))}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <ul className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
                  {targets.map((b) => {
                    const r = rows[b.id];
                    if (!r) return null;
                    return (
                      <li key={b.id} className="flex items-center gap-3 border-t border-divider py-2 first:border-t-0">
                        <input
                          id={`${uid}-${b.id}`}
                          type="checkbox"
                          checked={r.on}
                          onChange={(e) => set(b.id, { on: e.target.checked })}
                          className="size-5 shrink-0 accent-[var(--foreground)]"
                        />
                        <label htmlFor={`${uid}-${b.id}`} className="min-w-0 flex-1 cursor-pointer">
                          <span className="block truncate text-[0.9375rem]">{b.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {b.planned ? `Plan ${formatMoney(b.planned)} · has ${formatMoney(b.allocated)}` : `No plan · has ${formatMoney(b.allocated)}`}
                          </span>
                        </label>
                        <input
                          aria-label={`Amount for ${b.name}`}
                          value={r.amount}
                          onChange={(e) => set(b.id, { amount: formatAmountInput(e.target.value), on: true })}
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="0"
                          className={cn(field, "figure w-28 shrink-0 text-right sm:w-32", !r.on && "text-muted-foreground")}
                        />
                      </li>
                    );
                  })}
                </ul>
                <div className="flex flex-col gap-3 border-t border-divider px-5 pt-3 pb-5">
                  <p className={cn("text-sm", over ? "text-destructive" : "text-muted-foreground")}>
                    {picked.length} ticked · <span className="figure text-foreground">{formatMoney(total)}</span> of {formatMoney(held(fund))} in Unallocated
                    {over && ". That's more than it holds; Unallocated in this Fund will go below zero"}
                  </p>
                  {error && <p role="alert" className="rounded-panel bg-destructive-soft/50 p-4 text-sm text-destructive">{error}</p>}
                  <Button type="submit" size="lg" disabled={busy || !picked.length}>
                    Allocate {formatMoney(total)}
                  </Button>
                </div>
              </form>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
