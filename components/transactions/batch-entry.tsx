"use client";

import { CheckCircleIcon, ClipboardTextIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { deleteRecord, saveRecords } from "@/app/(app)/actions";
import { blank, CATEGORY_KIND, toInput, useFunds, type State } from "@/components/record/record-form";
import { useRecord } from "@/components/record/record-provider";
import { toasts } from "@/components/record/toast";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/tip";
import { amountHint, formatAmountInput, formatMoney, parseAmount } from "@/lib/format";
import { matchName, parsePaste, splitSign, type Named } from "@/lib/match";
import { fieldErrors, recordInput, TYPE_LABELS, TYPES, type RecordType } from "@/lib/record";
import { matchesShortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

const cell =
  "h-11 w-full min-w-0 rounded-field bg-field px-3 text-base outline-none focus-visible:shadow-[0_0_0_2px_var(--secondary)] data-guess:shadow-[0_0_0_2px_var(--hue-apricot)] aria-invalid:shadow-[0_0_0_2px_var(--destructive)] disabled:bg-field/60 disabled:text-muted-foreground";
const cols =
  "grid grid-cols-[8.75rem_minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-2";
// The paste signs, shown in the type menu so they are learned by use.
const SIGN: Record<RecordType, string> = { expense: "−", income: "+", saving: "~", transfer: "=" };

type Picked = "fund" | "toFund" | "subcategoryId" | "envelopeId";
type Row = {
  id: string;
  type: RecordType;
  item: string;
  amount: string;
  /** The user's own side: where the money leaves from, or lands in for income. Empty means the default Fund. */
  fund: string;
  /** Where a transfer lands. */
  toFund: string;
  subcategoryId: string;
  envelopeId: string;
  /** Filled by a close match, so it gets a second look. */
  guessed: Picked[];
  /** Pasted text that matched nothing, kept to show what was typed. */
  unmatched: Partial<Record<Picked, string>>;
};

const newRow = (type: RecordType = "expense"): Row => ({
  id: crypto.randomUUID(),
  type,
  item: "",
  amount: "",
  fund: "",
  toFund: "",
  subcategoryId: "",
  envelopeId: "",
  guessed: [],
  unmatched: {},
});
const isEmpty = (r: Row) => !r.item.trim() && !r.amount.trim();
const unpick = (r: Row, key: Picked) => ({ guessed: r.guessed.filter((g) => g !== key), unmatched: { ...r.unmatched, [key]: undefined } });

/**
 * Several records on one date: a receipt, or a week of entries at once. Rows can be typed or pasted;
 * pasted Fund, category and Budget names are matched to the user's own, never created.
 */
export function BatchEntry({ onClose }: { onClose: () => void }) {
  const { data } = useRecord();
  const funds = useFunds(data);
  // An expense State: its source is the default Fund, its destination External.
  const [head, setHead] = useState<State>(() => blank(funds));
  const [rows, setRows] = useState<Row[]>(() => [newRow(), newRow(), newRow()]);
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({});
  const [message, setMessage] = useState("");
  const [paste, setPaste] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const uid = useId();
  const fid = (name: string) => `${uid}-${name}`;

  const budgets = data.envelopes.filter((e) => !e.isSystem);
  const categoriesOf = (type: RecordType) => data.categories.filter((c) => c.kind === CATEGORY_KIND[type]);
  const fundOptions: Named[] = funds.sources.map((a) => ({ id: a.id, names: [a.name] }));
  const budgetOptions: Named[] = budgets.map((e) => ({ id: e.id, names: [e.name] }));
  const categoryOptions = (type: RecordType): Named[] =>
    categoriesOf(type).flatMap((c) => c.subs.map((s) => ({ id: s.id, names: [s.name, `${c.name} / ${s.name}`, `${c.name} ${s.name}`] })));

  const update = (id: string, change: (r: Row) => Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...change(r) } : r)));
    setErrors((e) => ({ ...e, [id]: {} }));
    setMessage("");
  };
  // Categories belong to one type, so a type change clears the row's category.
  const setType = (r: Row, type: RecordType): Partial<Row> => (type === r.type ? {} : { type, subcategoryId: "", ...unpick(r, "subcategoryId") });

  const addRow = () => {
    // A new row keeps the type of the one above, so a run of incomes stays incomes.
    const row = newRow(rows.at(-1)?.type);
    setRows((rs) => [...rs, row]);
    requestAnimationFrame(() => document.getElementById(fid(`item-${row.id}`))?.focus());
  };

  function addPasted() {
    const pasted = parsePaste(paste ?? "").map((p) => {
      const row = { ...newRow(p.type), item: p.item, amount: formatAmountInput(p.amount) };
      const fill = (key: Picked, text: string, options: Named[]) => {
        if (!text) return;
        const match = matchName(text, options);
        if (!match) row.unmatched[key] = text;
        else {
          row[key] = match.id;
          if (!match.exact) row.guessed.push(key);
        }
      };
      fill("fund", p.fund, fundOptions);
      fill("toFund", p.toFund, fundOptions);
      fill("subcategoryId", p.category, categoryOptions(p.type));
      fill("envelopeId", p.budget, budgetOptions);
      return row;
    });
    if (pasted.length) setRows((rs) => [...rs.filter((r) => !isEmpty(r)), ...pasted]);
    setPaste(null);
  }

  const inputOf = (r: Row) => {
    const own = r.fund || head.sourceAccountId;
    const transfer = r.type === "transfer";
    // `~` with a savings Budget keeps the money in its Fund and moves it there, out of Unallocated.
    const keep = r.type === "saving" && data.envelopes.some((e) => e.isSavings && e.id === r.envelopeId);
    return toInput({
      ...head,
      id: r.id,
      type: r.type,
      item: r.item,
      amount: r.amount,
      sourceAccountId: r.type === "income" ? funds.external : own,
      destAccountId: r.type === "income" || keep ? own : transfer ? r.toFund : funds.external,
      subcategoryId: transfer ? "" : r.subcategoryId,
      sourceEnvelopeId: transfer || keep ? "" : r.envelopeId,
      destEnvelopeId: transfer ? "" : r.envelopeId,
      classification: "",
      planItemId: null,
    });
  };

  const filled = rows.filter((r) => !isEmpty(r));
  const sum = (types: RecordType[]) => filled.reduce((n, r) => n + (types.includes(r.type) ? (parseAmount(r.amount) ?? 0) : 0), 0);
  const out = sum(["expense", "saving"]);
  const income = sum(["income"]);

  async function submit() {
    if (busy) return;
    const found: typeof errors = {};
    for (const r of filled) {
      const input = inputOf(r);
      const parsed = recordInput.safeParse(input);
      const fields = parsed.success ? {} : fieldErrors(parsed.error);
      if (!Number.isFinite(input.amount)) fields.amount = r.amount.trim() ? (amountHint(r.amount) ?? "Use 18.000, 50rb or 1,5jt") : "Enter an amount";
      // A pasted Fund that matched nothing must not quietly become the default one.
      if (r.unmatched.fund && !r.fund) fields.fund = `No Fund called "${r.unmatched.fund}"`;
      if (r.type === "transfer" && !r.toFund)
        fields.toFund = r.unmatched.toFund ? `No Fund called "${r.unmatched.toFund}"` : "Pick where the transfer goes";
      if (Object.keys(fields).length) found[r.id] = fields;
    }
    if (!filled.length) return setMessage("Add at least one row.");
    if (Object.keys(found).length) {
      setErrors(found);
      const first = filled.find((r) => found[r.id])!;
      return setMessage(`Row ${rows.indexOf(first) + 1}: ${Object.values(found[first.id])[0]}`);
    }
    setBusy(true);
    try {
      const inputs = filled.map(inputOf);
      const result = await saveRecords(inputs);
      if (!result.ok) {
        const row = result.index === undefined ? undefined : filled[result.index];
        if (row) setErrors({ [row.id]: result.fields ?? {} });
        return setMessage(row ? result.error.replace(/^Row \d+/, `Row ${rows.indexOf(row) + 1}`) : result.error);
      }
      const id = toasts.add({
        title: `Saved ${inputs.length} ${inputs.length === 1 ? "record" : "records"}`,
        description: [out && `Out ${formatMoney(out)}`, income && `In ${formatMoney(income)}`].filter(Boolean).join(" · ") || undefined,
        timeout: 8000,
        actionProps: {
          children: "Undo",
          async onClick() {
            toasts.close(id);
            const removed = await Promise.all(inputs.map((i) => deleteRecord(i.id)));
            toasts.add({ title: removed.every(Boolean) ? `Removed ${inputs.length}` : "Couldn't undo all of them", timeout: 3000 });
          },
        },
      });
      setRows([newRow(), newRow(), newRow()]);
      setErrors({});
      setMessage("");
    } catch {
      setMessage("You're offline. Batches need a connection; use Record to keep entries on this device.");
    } finally {
      setBusy(false);
    }
  }

  const fundSelect = (r: Row, key: "fund" | "toFund", label: string, invalid: boolean) => (
    <select
      aria-label={label}
      value={r[key]}
      onChange={(e) => update(r.id, (x) => ({ [key]: e.target.value, ...unpick(x, key) }))}
      data-guess={r.guessed.includes(key) || undefined}
      aria-invalid={invalid || undefined}
      className={cell}
    >
      <option value="">
        {r.unmatched[key] ? `"${r.unmatched[key]}"?` : key === "fund" ? `↑ ${funds.sources.find((a) => a.id === head.sourceAccountId)?.name ?? ""}` : "To…"}
      </option>
      {funds.sources.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );

  return (
    <form
      noValidate
      aria-label="Batch entry"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (matchesShortcut(e.nativeEvent, data.shortcuts.saveAndAddAnother)) {
          e.preventDefault();
          submit();
        } else if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
          // Enter on the last row starts a new one instead of saving the batch.
          e.preventDefault();
          if (e.target.closest("[data-row]")?.getAttribute("data-row") === rows.at(-1)?.id) addRow();
        }
      }}
      className="hidden flex-col gap-2 rounded-panel bg-panel p-3 lg:flex"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_auto_auto] items-center gap-2">
        <input type="date" aria-label="Date" value={head.date} onChange={(e) => setHead((h) => ({ ...h, date: e.target.value }))} className={cell} />
        <select
          aria-label="Default Fund"
          value={head.sourceAccountId}
          onChange={(e) => setHead((h) => ({ ...h, sourceAccountId: e.target.value }))}
          className={cell}
        >
          {funds.sources.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <span />
        <Button type="button" variant="ghost" onClick={() => setPaste(paste === null ? "" : null)} className="h-11 px-3 text-[0.9375rem] text-muted-foreground">
          <ClipboardTextIcon aria-hidden className="size-4" />
          Paste
        </Button>
        <Tip label="Back to one at a time">
          <Button type="button" variant="ghost" onClick={onClose} className="size-11 px-0 text-muted-foreground">
            <XIcon aria-hidden className="size-5" />
          </Button>
        </Tip>
      </div>

      {paste !== null && (
        <div className="flex flex-col gap-2">
          <label htmlFor={fid("paste")} className="px-1 text-[0.8125rem] text-muted-foreground">
            One record per line: item and amount (either order), then category, Budget and Fund if you like, separated by tabs or semicolons.
            Start with + for income, ~ for saving or = for a transfer; plain lines are expenses. A saving with a savings Budget stays in
            its Fund and goes into that Budget. A transfer lists Funds
            instead: &quot;=Top up; 100k; Gopay&quot;, or from and to: &quot;=Move; 1jt; Jago; Cash&quot;.
          </label>
          <textarea
            id={fid("paste")}
            autoFocus
            rows={4}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder={"Nasi goreng; 25rb; Food\n-15k mama lika\n+Gaji 5jt\n=Top up; 100k; Gopay"}
            className="w-full rounded-field bg-field p-3 text-base outline-none focus-visible:shadow-[0_0_0_2px_var(--secondary)]"
          />
          <Button type="button" variant="secondary" onClick={addPasted} className="h-11 self-end px-4 text-[0.9375rem]">
            Add rows
          </Button>
        </div>
      )}

      <div className={cn(cols, "px-1 text-[0.8125rem] text-muted-foreground")} aria-hidden>
        <span>Type</span>
        <span>Item</span>
        <span className="text-right">Amount</span>
        <span>Fund</span>
        <span>Category or To</span>
        <span>Budget</span>
        <span className="w-11" />
      </div>

      {rows.map((r, i) => {
        const err = errors[r.id] ?? {};
        const n = i + 1;
        const transfer = r.type === "transfer";
        const ownKey = r.type === "income" ? "destAccountId" : "sourceAccountId";
        return (
          <div key={r.id} data-row={r.id} className={cols}>
            <select aria-label={`Type, row ${n}`} value={r.type} onChange={(e) => update(r.id, (x) => setType(x, e.target.value as RecordType))} className={cell}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {SIGN[t]} {TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <input
              id={fid(`item-${r.id}`)}
              aria-label={`Item, row ${n}`}
              value={r.item}
              onChange={(e) => update(r.id, () => ({ item: e.target.value }))}
              autoComplete="off"
              aria-invalid={!!err.item || undefined}
              className={cell}
            />
            <input
              aria-label={`Amount, row ${n}`}
              value={r.amount}
              onChange={(e) =>
                update(r.id, (x) => {
                  // A typed sign sets the type, the same as in a paste: "+5jt" is income.
                  const [type, amount] = splitSign(e.target.value);
                  return { amount: formatAmountInput(amount), ...(type && setType(x, type)) };
                })
              }
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={!!err.amount || undefined}
              className={cn(cell, "figure text-right")}
            />
            {fundSelect(r, "fund", `${r.type === "income" ? "Into" : "From"} Fund, row ${n}`, !!(err.fund || err[ownKey]))}
            {transfer ? (
              fundSelect(r, "toFund", `To Fund, row ${n}`, !!(err.toFund || err.destAccountId || err.destEnvelopeId))
            ) : (
              <select
                aria-label={`Category, row ${n}`}
                value={r.subcategoryId}
                onChange={(e) => update(r.id, (x) => ({ subcategoryId: e.target.value, ...unpick(x, "subcategoryId") }))}
                data-guess={r.guessed.includes("subcategoryId") || (!r.subcategoryId && !!r.unmatched.subcategoryId) || undefined}
                aria-invalid={!!err.subcategoryId || undefined}
                className={cell}
              >
                <option value="">{r.unmatched.subcategoryId ? `"${r.unmatched.subcategoryId}"? None` : "None"}</option>
                {categoriesOf(r.type).map((c) => (
                  <optgroup key={c.id} label={c.name}>
                    {c.subs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
            <select
              aria-label={`Budget, row ${n}`}
              value={transfer ? "" : r.envelopeId}
              disabled={transfer}
              onChange={(e) => update(r.id, (x) => ({ envelopeId: e.target.value, ...unpick(x, "envelopeId") }))}
              data-guess={(!transfer && (r.guessed.includes("envelopeId") || (!r.envelopeId && !!r.unmatched.envelopeId))) || undefined}
              aria-invalid={!!(err.sourceEnvelopeId || err.destEnvelopeId) || undefined}
              className={cell}
            >
              <option value="">{!transfer && r.unmatched.envelopeId ? `"${r.unmatched.envelopeId}"? Default` : "Default"}</option>
              {budgets.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            <Tip label={`Remove row ${n}`}>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.id !== r.id) : [newRow()]))}
                className="size-11 px-0 text-muted-foreground"
              >
                <XIcon aria-hidden className="size-4" />
              </Button>
            </Tip>
          </div>
        );
      })}

      <div className="flex items-center gap-3 pt-1">
        <Button type="button" variant="ghost" onClick={addRow} className="h-11 px-3 text-[0.9375rem] text-muted-foreground">
          <PlusIcon aria-hidden className="size-4" />
          Row
        </Button>
        <p className="flex-1 text-right text-sm text-muted-foreground">
          {filled.length} {filled.length === 1 ? "record" : "records"} · Out <span className="figure text-foreground">{formatMoney(out)}</span>
          {income > 0 && (
            <>
              {" "}
              · In <span className="figure text-foreground">{formatMoney(income)}</span>
            </>
          )}
        </p>
        <Button type="submit" disabled={busy} className="h-11 px-4 text-[0.9375rem]">
          <CheckCircleIcon weight="fill" aria-hidden className="size-5" />
          Save all
        </Button>
      </div>
      {rows.some((r) => r.guessed.length || Object.values(r.unmatched).some(Boolean)) && (
        <p className="px-1 text-sm text-muted-foreground">Tinted cells were guessed or not found. Check them before saving.</p>
      )}
      {message && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {message}
        </p>
      )}
    </form>
  );
}
