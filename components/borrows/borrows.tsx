"use client";

import { ArrowDownLeftIcon, ArrowUpRightIcon, CaretDownIcon, CheckCircleIcon } from "@phosphor-icons/react";
import { Dialog } from "@base-ui/react/dialog";
import { createContext, use, useId, useState } from "react";
import { addBorrow, deleteBorrow, settleBorrows, shareBorrows, stopSharing, updateBorrow } from "@/app/(app)/actions";
import { toasts } from "@/components/record/toast";
import { DateField } from "@/components/record/record-form";
import { fieldClass, labelClass, RowMenu, SlidingPill, useAction } from "@/components/shell/action";
import { Button } from "@/components/ui/button";
import { today } from "@/lib/calendar";
import { owedPerRow, paybackOf, repaySplit } from "@/lib/finance";
import { amountHint, formatAmountInput, formatDate, formatMoney, parseAmount } from "@/lib/format";
import { cn } from "@/lib/utils";

type Option = { id: string; name: string };
type Loan = { amount: number; date: string; envelopeId: string | null };
export type BorrowRow = {
  id: string;
  item: string;
  amount: number;
  date: string;
  fund: string | null;
  fundId: string | null;
  envelopeId: string | null;
  /** Its money records as Budget amounts; several for a repayment split over Budgets. */
  splits: { envelopeId: string | null; amount: number }[];
};

/** A borrow being edited in the form: picked from an item's menu, cleared on save or cancel. */
type Editing = { id: string; person: string; row: BorrowRow };
const EditContext = createContext<{ editing: Editing | null; setEditing: (e: Editing | null) => void }>({
  editing: null,
  setEditing: () => {},
});

/** Lets an item's Edit fill the Add form, which sits elsewhere on the page. */
export function BorrowEditProvider({ children }: { children: React.ReactNode }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  return <EditContext value={{ editing, setEditing }}>{children}</EditContext>;
}

const DIRECTIONS = [
  { value: "out", label: "Money out", hint: "Lent, paid for them, or paid back" },
  { value: "in", label: "Money in", hint: "Borrowed, or got paid back" },
] as const;

type FormProps = {
  people: string[];
  funds: Option[];
  budgets: (Option & { isSystem: boolean })[];
  /** Open rows per person who owes you, for splitting a repayment. */
  open: Record<string, Loan[]>;
};

/**
 * Adds a borrow row: positive when money went out to the person, negative when it came in. With a
 * Fund it also moves the money; a repayment goes back over the Budgets it was lent from. An item's
 * Edit fills it in instead, with the person and direction locked.
 */
export function BorrowForm(props: FormProps) {
  const { editing, setEditing } = use(EditContext);
  return <BorrowFormFields key={editing?.id ?? "new"} {...props} editing={editing} done={() => setEditing(null)} />;
}

function BorrowFormFields({ people, funds, budgets, open, editing, done }: FormProps & { editing: Editing | null; done: () => void }) {
  const blank = { person: "", direction: "out" as "out" | "in", item: "", amount: "", date: today(), fund: "", budget: "" };
  const was = editing?.row;
  const [form, setForm] = useState(
    was
      ? {
          person: editing.person,
          direction: was.amount > 0 ? ("out" as const) : ("in" as const),
          item: was.item,
          amount: formatAmountInput(String(Math.abs(was.amount))),
          date: was.date,
          fund: was.fundId ?? "",
          budget: (was.amount > 0 || was.splits.length < 2 ? was.envelopeId : null) ?? "",
        }
      : blank,
  );
  // Split amounts the user typed over the suggestion, by Budget; cleared when the suggestion changes.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const { run, pending, alert, setError } = useAction();
  const uid = useId();
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (k === "person" || k === "amount" || k === "direction") setEdits({});
  };
  const names = new Map(budgets.map((b) => [b.id, b.name]));
  const unallocated = budgets.find((b) => b.isSystem)?.id ?? null;
  const loans = open[form.person.trim()];
  // An edited repayment keeps its own split to adjust; a new one is suggested oldest loan first.
  const kept = was && was.amount < 0 && was.splits.length > 1 ? was.splits : null;
  const repaying = form.direction === "in" && !!form.fund && (!!kept || !!loans);
  const amount = parseAmount(form.amount) ?? 0;
  const splits = !repaying || amount <= 0 ? [] : kept ?? repaySplit(loans, amount).map((x) => ({ ...x, envelopeId: x.envelopeId ?? unallocated }));
  const splitAmount = (x: (typeof splits)[number]) => (edits[x.envelopeId ?? ""] !== undefined ? (parseAmount(edits[x.envelopeId ?? ""]) ?? 0) : x.amount);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount) return setError(amountHint(form.amount) ?? "Enter an amount like 50rb or 1,5jt");
    const chosen = splits.map((x) => ({ envelopeId: x.envelopeId, amount: splitAmount(x) })).filter((x) => x.amount > 0);
    if (splits.length && chosen.reduce((s, x) => s + x.amount, 0) !== amount)
      return setError(`The Budget amounts add up to ${formatMoney(chosen.reduce((s, x) => s + x.amount, 0))}, not ${formatMoney(amount)}`);
    const input = {
      person: form.person,
      direction: form.direction,
      item: form.item,
      amount,
      date: form.date,
      sourceAccountId: form.fund || null,
      envelopeId: form.budget || null,
      ...(chosen.length ? { splits: chosen } : {}),
    };
    if (editing) return run(() => updateBorrow(editing.id, input), "Changes saved", done);
    run(() => addBorrow(input), `Saved for ${form.person.trim()}`, () => setForm({ ...blank, date: form.date }));
  }

  return (
    <form id="borrow-form" noValidate onSubmit={submit} className="grid scroll-mt-4 grid-cols-2 gap-x-3 gap-y-4 rounded-panel bg-panel p-4">
      {editing && (
        <div className="col-span-2 flex items-center justify-between gap-3 rounded-field bg-field py-2 pr-2 pl-3">
          <p className="min-w-0 truncate text-sm">
            Editing <span className="font-medium">{editing.row.item}</span> with {editing.person}
          </p>
          <Button type="button" variant="secondary" onClick={done} className="h-11 shrink-0 px-4 text-[0.9375rem]">
            Cancel
          </Button>
        </div>
      )}
      <fieldset className="col-span-2" disabled={!!editing}>
        <legend className="mb-2 text-[0.8125rem] font-medium text-muted-foreground">Which way</legend>
        <div className="relative grid grid-cols-2 gap-1 rounded-button bg-background p-1">
          <SlidingPill count={2} index={form.direction === "out" ? 0 : 1} />
          {DIRECTIONS.map((d) => (
            <label key={d.value} className="relative">
              <input
                type="radio"
                name={`${uid}-direction`}
                value={d.value}
                checked={form.direction === d.value}
                onChange={() => set("direction", d.value)}
                className="peer sr-only"
              />
              <span className="flex min-h-11 cursor-pointer flex-col justify-center rounded-field px-3 py-1.5 text-[0.9375rem] text-muted-foreground transition-colors duration-300 peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-primary">
                <span className="font-medium">{d.label}</span>
                <span className="text-xs">{d.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className={labelClass}>
        Person
        <input
          value={form.person}
          disabled={!!editing}
          onChange={(e) => set("person", e.target.value)}
          list={`${uid}-people`}
          autoComplete="off"
          placeholder="Who"
          className={fieldClass}
        />
        <datalist id={`${uid}-people`}>
          {people.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </label>
      <label className={labelClass}>
        Amount
        <input
          value={form.amount}
          onChange={(e) => set("amount", formatAmountInput(e.target.value))}
          inputMode="numeric"
          autoComplete="off"
          placeholder="Rp 0"
          className={cn(fieldClass, "figure")}
        />
      </label>
      <label className={cn(labelClass, "col-span-2")}>
        What for
        <input value={form.item} onChange={(e) => set("item", e.target.value)} autoComplete="off" placeholder="Dinner, rent share" className={fieldClass} />
      </label>
      <div className={cn(labelClass, "col-span-2 sm:col-span-1")}>
        <label htmlFor={`${uid}-date`}>Date</label>
        <DateField id={`${uid}-date`} value={form.date} onChange={(v) => set("date", v)} />
      </div>
      <label className={labelClass}>
        Fund
        <select value={form.fund} onChange={(e) => set("fund", e.target.value)} className={fieldClass}>
          <option value="">None, tally only</option>
          {funds.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {repaying ? (
        <fieldset className="col-span-2">
          <legend className="mb-2 text-[0.8125rem] font-medium text-muted-foreground">{kept ? "Back into" : "Back into, oldest loan first"}</legend>
          {splits.length === 0 ? (
            <p className="text-sm text-muted-foreground">Enter the amount to see where it goes.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {splits.map((x) => (
                <li key={x.envelopeId ?? ""} className="flex items-center justify-between gap-3">
                  <label htmlFor={`${uid}-split-${x.envelopeId}`} className="min-w-0 text-[0.9375rem]">
                    {names.get(x.envelopeId ?? "") ?? "Unallocated"}
                  </label>
                  <input
                    id={`${uid}-split-${x.envelopeId}`}
                    value={edits[x.envelopeId ?? ""] ?? formatAmountInput(String(x.amount))}
                    onChange={(e) => setEdits((m) => ({ ...m, [x.envelopeId ?? ""]: formatAmountInput(e.target.value) }))}
                    inputMode="numeric"
                    autoComplete="off"
                    className={cn(fieldClass, "figure w-40")}
                  />
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      ) : (
        <label className={labelClass}>
          {form.direction === "out" ? "From Budget" : "Into Budget"}
          <select value={form.budget} onChange={(e) => set("budget", e.target.value)} disabled={!form.fund} className={fieldClass}>
            <option value="">Unallocated</option>
            {budgets
              .filter((b) => !b.isSystem)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {alert && <div className="col-span-2">{alert}</div>}
      <Button type="submit" size="lg" disabled={pending} className="col-span-2">
        <CheckCircleIcon weight="fill" aria-hidden className="size-5" />
        {editing ? "Save changes" : "Save"}
      </Button>
      <p className="col-span-2 text-xs text-muted-foreground">
        With a Fund, the money leaves or reaches it here. It isn&apos;t counted as spending or income.
      </p>
    </form>
  );
}

const phrase = (net: number) => (net > 0 ? "owes you" : net < 0 ? "you owe" : "even");

/** How many of a person's rows show when their group opens, and how many more each Show more adds. */
const RECENT = 5;
const PAGE = 10;

/**
 * One person's open rows and their net, as an accordion that starts closed. Opening shows the
 * newest rows first (they arrive newest first). Mark settled appears once the net is zero.
 */
export function PersonGroup({
  person,
  net,
  rows,
  settled,
  share,
}: {
  person: string;
  net: number;
  rows: BorrowRow[];
  settled?: boolean;
  /** The token of this person's share link, null when not shared; left out where sharing isn't offered. */
  share?: string | null;
}) {
  const { run, pending, alert } = useAction();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(RECENT);
  const id = useId();
  const shown = rows.slice(0, count);
  const left = rows.length - shown.length;
  const owed = settled ? new Map<string, number>() : owedPerRow(rows);
  return (
    <li className="border-t border-divider first:border-t-0">
      <div className="flex items-center gap-2 pr-4">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className={cn("-mr-4 flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-panel py-2 pr-4 pl-4 text-left transition-colors hover:bg-accent", open && "bg-accent")}
        >
          <span className="min-w-0">
            <span className={cn("block truncate text-[0.9375rem]", open && "font-medium")}>{person}</span>
            <span className="block text-xs text-muted-foreground">
              {rows.length} {rows.length === 1 ? "item" : "items"}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-3">
            {net !== 0 && !settled && (
              <span className="text-right">
                <span className="figure">{formatMoney(Math.abs(net))}</span>
                <span className={cn("block text-xs", net < 0 ? "text-destructive" : "text-muted-foreground")}>{phrase(net)}</span>
              </span>
            )}
            {net === 0 && !settled && (
              <span className="text-right">
                <span className="block text-[0.9375rem]">Even</span>
                <span className="block text-xs text-muted-foreground">Ready to settle</span>
              </span>
            )}
            <CaretDownIcon
              weight="fill"
              aria-hidden
              className={cn("size-4 text-quiet-control transition-transform duration-300", open && "rotate-180")}
            />
          </span>
        </button>
      </div>
      {/* Always rendered so it can grow and shrink; inert while closed so nothing in it takes focus. */}
      <div
        id={id}
        inert={!open}
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          {net === 0 && !settled && (
            <div className="mx-4 mt-2 mb-1 flex items-center justify-between gap-3 rounded-field bg-field py-2 pr-2 pl-3">
              <p className="text-sm text-muted-foreground">You&apos;re even. Settling moves these rows to history.</p>
              <Button disabled={pending} onClick={() => run(() => settleBorrows(person), `Settled with ${person}`)} className="h-11 shrink-0 px-4 text-[0.9375rem]">
                <CheckCircleIcon weight="fill" aria-hidden className="size-5" />
                Mark settled
              </Button>
            </div>
          )}
          <ul className="pb-1">
            {shown.map((r) => (
              <BorrowLine
                key={r.id}
                row={r}
                muted={settled}
                // Only rows with money still owed on them can be paid back, for that much.
                payback={owed.has(r.id) ? { person, max: owed.get(r.id)! } : undefined}
                person={settled ? undefined : person}
              />
            ))}
          </ul>
          {rows.length > RECENT && (
            <button
              type="button"
              onClick={() => setCount((c) => (left > 0 ? c + PAGE : RECENT))}
              className="mb-2 ml-2 h-11 rounded-button px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              {left > 0 ? `Show ${Math.min(PAGE, left)} more` : "Show fewer"}
            </button>
          )}
          {share !== undefined && <ShareLink person={person} token={share} />}
        </div>
      </div>
      {alert && <div className="px-4 pb-3">{alert}</div>}
    </li>
  );
}

export function BorrowLine({
  row,
  muted,
  payback,
  person,
}: {
  row: BorrowRow;
  muted?: boolean;
  payback?: { person: string; max: number };
  /** Set while the row can be edited (not settled). */
  person?: string;
}) {
  const { run, alert } = useAction();
  const { setEditing } = use(EditContext);
  const [paying, setPaying] = useState(false);
  const out = row.amount > 0;
  const edit = (p: string) => {
    setEditing({ id: row.id, person: p, row });
    requestAnimationFrame(() => document.getElementById("borrow-form")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-2 py-0.5 pr-1 pl-4">
      <span className="flex min-w-0 items-center gap-3 py-1.5">
        {/* Direction at a glance: apricot ↗ when money left you, mint ↙ when it came back. */}
        <span
          aria-hidden
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full text-foreground",
            out ? "bg-(--hue-apricot)" : "bg-(--hue-mint)",
            muted && "opacity-50",
          )}
        >
          {out ? <ArrowUpRightIcon weight="fill" className="size-4" /> : <ArrowDownLeftIcon weight="fill" className="size-4" />}
        </span>
        <span className="min-w-0">
          <span className={cn("block truncate text-[0.9375rem]", muted && "text-muted-foreground")}>{row.item}</span>
          <span className="mt-px block truncate text-xs text-muted-foreground">
            {[formatDate(row.date), out ? "Money out" : "Money in", row.fund].filter(Boolean).join(" · ")}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center">
        {/* Unsigned: the direction is in the line above, and red would read as a debt. */}
        <span className={cn("figure text-[0.9375rem]", muted && "text-muted-foreground")}>{formatMoney(Math.abs(row.amount))}</span>
        <RowMenu
          label={`Actions for ${row.item}`}
          actions={[
            ...(payback ? [{ label: "Paid back", onClick: () => setPaying(true) }] : []),
            ...(person ? [{ label: "Edit", onClick: () => edit(person) }] : []),
            { label: "Delete", destructive: true, onClick: () => run(() => deleteBorrow(row.id), `Deleted ${row.item}`) },
          ]}
        />
      </span>
      {alert && <div className="basis-full pr-3 pb-2">{alert}</div>}
      {payback && <PaybackDialog payback={paying ? paybackOf(row, payback.person, payback.max) : null} onClose={() => setPaying(false)} />}
    </li>
  );
}

type Payback = ReturnType<typeof paybackOf>;

/**
 * Confirms a Paid back: the date (today) and the amount (what is still owed on the item, less for
 * a partial payback). Shared by Borrows and Transactions. Open while `payback` is set.
 */
export function PaybackDialog({ payback, onClose }: { payback: Payback | null; onClose: () => void }) {
  return (
    <Dialog.Root open={!!payback} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/35 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Viewport className="fixed inset-0 z-50 flex items-end justify-center lg:items-center">
          <Dialog.Popup className="w-full overflow-hidden rounded-t-sheet bg-background pb-[env(safe-area-inset-bottom)] outline-none transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] data-ending-style:translate-y-full data-starting-style:translate-y-full lg:max-w-md lg:rounded-sheet lg:transition-[opacity,scale] lg:data-ending-style:translate-y-0 lg:data-ending-style:scale-95 lg:data-ending-style:opacity-0 lg:data-starting-style:translate-y-0 lg:data-starting-style:scale-95 lg:data-starting-style:opacity-0">
            {payback && <PaybackFields payback={payback} onClose={onClose} />}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PaybackFields({ payback, onClose }: { payback: Payback; onClose: () => void }) {
  const [amount, setAmount] = useState(formatAmountInput(String(payback.amount)));
  const [date, setDate] = useState(today());
  const { run, pending, alert, setError } = useAction();
  const uid = useId();
  const from = payback.direction === "in";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = parseAmount(amount);
    if (!n) return setError(amountHint(amount) ?? "Enter an amount like 50rb or 1,5jt");
    if (n > payback.amount) return setError(`Only ${formatMoney(payback.amount)} is still owed on this item`);
    const input = { ...payback, amount: n, date, ...(payback.splits ? { splits: [{ envelopeId: payback.envelopeId, amount: n }] } : {}) };
    run(() => addBorrow(input), `${formatMoney(n)} paid back`, onClose);
  }

  return (
    <form noValidate onSubmit={submit}>
      <div className="flex items-center justify-between px-5 pt-4">
        <Dialog.Title className="text-base font-medium">Paid back</Dialog.Title>
        <Dialog.Close className="-mr-3 h-11 rounded-button px-3 text-[0.9375rem] text-muted-foreground hover:bg-accent">Close</Dialog.Close>
      </div>
      <Dialog.Description className="px-5 text-[0.8125rem] text-muted-foreground">
        {payback.item.replace(/^Paid back: /, "")} · {from ? `from ${payback.person}` : `to ${payback.person}`}. {formatMoney(payback.amount)} still owed.
      </Dialog.Description>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 px-5 pt-4 pb-5">
        <label className={labelClass}>
          Amount
          <input
            value={amount}
            onChange={(e) => setAmount(formatAmountInput(e.target.value))}
            inputMode="numeric"
            autoComplete="off"
            className={cn(fieldClass, "figure")}
          />
        </label>
        <div className={labelClass}>
          <label htmlFor={`${uid}-date`}>Date</label>
          <DateField id={`${uid}-date`} value={date} onChange={setDate} />
        </div>
        {alert && <div className="col-span-2">{alert}</div>}
        <Button type="submit" size="lg" disabled={pending} className="col-span-2">
          <CheckCircleIcon weight="fill" aria-hidden className="size-5" />
          Save
        </Button>
      </div>
    </form>
  );
}

/** Lets the user give `person` a read-only link to what's between them, and take it back. */
function ShareLink({ person, token }: { person: string; token: string | null }) {
  const { run, pending, alert } = useAction();
  const quiet = "h-11 shrink-0 rounded-button px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50";
  async function copy() {
    const url = `${location.origin}/share/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      toasts.add({ title: `Link for ${person} copied`, timeout: 3000 });
    } catch {
      toasts.add({ title: url, timeout: 10000 });
    }
  }
  return (
    <div className="mx-4 mt-1 mb-3 rounded-field bg-field py-2 pr-2 pl-3">
      {token ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-sm text-muted-foreground">{person} can see this with a link</p>
          <span className="flex">
            <button type="button" onClick={copy} className={cn(quiet, "text-foreground")}>
              Copy link
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => shareBorrows(person), "New link made. The old one stopped working")} className={quiet}>
              New link
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => stopSharing(person), `Stopped sharing with ${person}`)} className={cn(quiet, "hover:text-destructive")}>
              Stop
            </button>
          </span>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Show {person} this list, no account needed</p>
          <button type="button" disabled={pending} onClick={() => run(() => shareBorrows(person), `Link for ${person} ready. Tap Copy link`)} className={cn(quiet, "text-foreground")}>
            Make a link
          </button>
        </div>
      )}
      {alert}
    </div>
  );
}
