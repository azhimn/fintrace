"use client";

import { CaretDoubleDownIcon, CaretDoubleUpIcon, CaretDownIcon, CaretUpIcon } from "@phosphor-icons/react";
import { Popover } from "@base-ui/react/popover";
import { useId, useState, ViewTransition } from "react";
import { archiveEnvelope, deleteEnvelope, reorder, saveAccount, saveCategory, saveEnvelope, saveSubcategory } from "@/app/(app)/actions";
import { Choice, fieldClass, labelClass, RowMenu, SwitchRow, useAction } from "@/components/shell/action";
import { IconBadge } from "@/components/shell/bits";
import { Button } from "@/components/ui/button";
import { formatAmountInput, formatMoney, parseAmount } from "@/lib/format";
import { HUES, envelopeHue, hueVar, nextHue } from "@/lib/hue";
import { ICONS, iconOf, type IconKey } from "@/lib/icons";
import { cn } from "@/lib/utils";

type Kind = "bank" | "e_wallet" | "cash" | "external";
type Look = { icon: string | null; hue: number };
export type Fund = Look & { id: string; name: string; kind: Kind; minBalance: number; countsAsUsable: boolean; archived: boolean };
export type Budget = Look & {
  id: string;
  name: string;
  isSystem: boolean;
  isSavings?: boolean;
  goal?: number | null;
  goalDate?: string | null;
  archived?: boolean;
  /** What it holds in today's open cycle, null when no Fund holds any share of it. */
  held?: number | null;
};
export type Category = Look & {
  id: string;
  name: string;
  kind: "income" | "expense" | "saving";
  archived: boolean;
  subs: { id: string; name: string; defaultClassification: "needs" | "wants" | null; defaultEnvelopeId: string | null }[];
};

const KINDS = { bank: "Bank", e_wallet: "E-wallet", cash: "Cash" } as const;
const CATEGORY_KINDS = { expense: "Expense", income: "Income", saving: "Saving" } as const;
const sr = "sr-only";

/** The ids with `id` swapped with its neighbour, or null at an edge. Only rows passing `same` count as neighbours. */
export function moved<T extends { id: string }>(rows: T[], id: string, step: -1 | 1, same: (a: T) => boolean = () => true) {
  const ids = rows.map((r) => r.id);
  const at = ids.indexOf(id);
  let to = at + step;
  while (to >= 0 && to < rows.length && !same(rows[to])) to += step;
  if (to < 0 || to >= rows.length) return null;
  [ids[at], ids[to]] = [ids[to], ids[at]];
  return ids;
}

/** `rows` with `id` moved to the top or bottom of the rows that pass `same`; null when it's already there. */
export function movedToEnd<T extends { id: string }>(rows: T[], id: string, end: "top" | "bottom", same: (a: T) => boolean = () => true) {
  const shown = rows.filter(same).map((r) => r.id);
  const target = end === "top" ? shown[0] : shown.at(-1);
  if (target === id) return null;
  const ids = rows.map((r) => r.id).filter((x) => x !== id);
  ids.splice(ids.indexOf(target!) + (end === "top" ? 0 : 1), 0, id);
  return ids;
}

export function Order({
  name,
  up,
  down,
  top,
  bottom,
  run,
}: {
  name: string;
  up: string[] | null;
  down: string[] | null;
  /** Shown only when given: jump straight to either end. */
  top?: string[] | null;
  bottom?: string[] | null;
  run: (ids: string[]) => void;
}) {
  const button =
    "flex size-11 shrink-0 items-center justify-center rounded-button text-quiet-control transition-colors enabled:cursor-pointer hover:bg-accent hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <span className="flex shrink-0">
      {top !== undefined && (
        <button type="button" aria-label={`Move ${name} to the top`} disabled={!top} onClick={() => top && run(top)} className={button}>
          <CaretDoubleUpIcon weight="fill" className="size-4" />
        </button>
      )}
      <button type="button" aria-label={`Move ${name} up`} disabled={!up} onClick={() => up && run(up)} className={button}>
        <CaretUpIcon weight="fill" className="size-4" />
      </button>
      <button type="button" aria-label={`Move ${name} down`} disabled={!down} onClick={() => down && run(down)} className={button}>
        <CaretDownIcon weight="fill" className="size-4" />
      </button>
      {bottom !== undefined && (
        <button type="button" aria-label={`Move ${name} to the bottom`} disabled={!bottom} onClick={() => bottom && run(bottom)} className={button}>
          <CaretDoubleDownIcon weight="fill" className="size-4" />
        </button>
      )}
    </span>
  );
}

/** The icon and pastel of a row, which opens a picker for both. `fixedHue` hides the pastels (Unallocated stays kraft). */
function LookPicker({
  name,
  icon,
  hue,
  fixedHue,
  onSave,
  open,
  onOpenChange,
}: {
  name: string;
  icon: IconKey;
  hue: number;
  fixedHue?: string;
  onSave: (patch: Partial<Look>) => void;
  /** Controlled open state, so a row menu's Change icon can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const choice =
    "flex size-10 cursor-pointer items-center justify-center rounded-full outline-none transition-[background-color,box-shadow,scale] duration-150 hover:bg-accent active:scale-90 motion-reduce:transition-none focus-visible:shadow-[0_0_0_2px_var(--secondary)] aria-pressed:bg-field aria-pressed:shadow-[0_0_0_2px_var(--secondary)]";
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger
        aria-label={`Icon and colour for ${name}`}
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-button transition-colors hover:bg-accent data-popup-open:bg-accent"
      >
        <IconBadge icon={icon} hue={fixedHue ?? hueVar(hue)} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={4} className="z-50">
          <Popover.Popup className="w-[min(22rem,calc(100vw-2rem))] origin-(--transform-origin) rounded-panel bg-panel p-3 shadow-[0_8px_24px_-8px_rgb(61_56_50/0.3)] outline-none transition-[opacity,scale] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none">
            <Popover.Title className="sr-only">Icon and colour for {name}</Popover.Title>
            {!fixedHue && (
              <div role="group" aria-label="Colour" className="mb-3 flex gap-1 border-b border-divider pb-3">
                {HUES.map((h, i) => (
                  <button key={h} type="button" aria-label={h} aria-pressed={i === hue} onClick={() => onSave({ hue: i })} className={choice}>
                    <span className="size-6 rounded-full" style={{ background: hueVar(i) }} />
                  </button>
                ))}
              </div>
            )}
            <div role="group" aria-label="Icon" className="grid grid-cols-8 gap-0.5">
              {(Object.keys(ICONS) as IconKey[]).map((key) => {
                const Icon = ICONS[key];
                return (
                  <button key={key} type="button" aria-label={key} aria-pressed={key === icon} onClick={() => onSave({ icon: key })} className={choice}>
                    <Icon weight="fill" className="size-5" />
                  </button>
                );
              })}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * Rename and Change icon for a row's ⋯ menu: Rename selects the row's name field, Change icon opens
 * its LookPicker. Both wait for the menu to close and hand focus back to its trigger.
 */
function useRowEdit() {
  const nameId = useId();
  const [picking, setPicking] = useState(false);
  const later = (fn: () => void) => setTimeout(fn, 0);
  const actions = [
    { label: "Rename", onClick: () => later(() => (document.getElementById(nameId) as HTMLInputElement | null)?.select()) },
    { label: "Change icon", onClick: () => later(() => setPicking(true)) },
  ];
  return { nameId, picker: { open: picking, onOpenChange: setPicking }, actions };
}

/** A text field that saves when it loses focus with a changed, non-empty value. */
function SavedText({ id, label, value, onSave, className }: { id?: string; label: string; value: string; onSave: (v: string) => void; className?: string }) {
  const [text, setText] = useState(value);
  return (
    <label className={cn("min-w-0", className)}>
      <span className={sr}>{label}</span>
      <input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const next = text.trim();
          if (!next) return setText(value);
          if (next !== value) onSave(next);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        autoComplete="off"
        className={cn(fieldClass, "-ml-3 bg-transparent transition-[background-color,box-shadow] hover:bg-field focus-visible:bg-field")}
      />
    </label>
  );
}

/**
 * The row that adds a Fund, Budget, category or subcategory. With `icon`, it also offers the icon and
 * pastel; left alone, the new row gets that icon and the least used pastel (`used` are the pastels
 * already taken), the same as the server would pick.
 */
function AddRow({
  placeholder,
  children,
  onAdd,
  icon,
  used = [],
}: {
  placeholder: string;
  children?: React.ReactNode;
  onAdd: (name: string, look: Partial<Look>) => Promise<string | null>;
  icon?: IconKey;
  used?: number[];
}) {
  const [picked, setPicked] = useState<Partial<Look>>({});
  const [name, setName] = useState("");
  const { run, pending, alert } = useAction();
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => onAdd(name, picked),
          `Added ${name.trim()}`,
          () => {
            setName("");
            setPicked({});
          },
        );
      }}
      className="flex flex-col gap-3 border-t border-divider px-4 py-3"
    >
      <div className="flex flex-wrap gap-2">
        {icon && (
          <LookPicker
            name={name.trim() || placeholder}
            icon={(picked.icon as IconKey | undefined) ?? icon}
            hue={picked.hue ?? nextHue(used)}
            onSave={(patch) => setPicked((p) => ({ ...p, ...patch }))}
          />
        )}
        <label className="min-w-40 flex-1">
          <span className={sr}>{placeholder}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} autoComplete="off" className={fieldClass} />
        </label>
        {children}
        <Button type="submit" size="lg" variant="secondary" disabled={pending} className="h-11 cursor-pointer text-[0.9375rem]">
          Add
        </Button>
      </div>
      {alert}
    </form>
  );
}

export function FundSettings({ funds }: { funds: Fund[] }) {
  const own = funds.filter((f) => f.kind !== "external");
  const external = funds.find((f) => f.kind === "external");
  const [kind, setKind] = useState<keyof typeof KINDS>("bank");
  // External stays last in the stored order, out of the way.
  const all = (ids: string[]) => (external ? [...ids, external.id] : ids);
  return (
    <ul className="rounded-panel bg-panel">
      {own.map((f) => (
        <FundRow
          key={f.id}
          fund={f}
          up={moved(own, f.id, -1)}
          down={moved(own, f.id, 1)}
          order={(ids) => reorder("accounts", all(ids))}
        />
      ))}
      {external && (
        <li className="border-t border-divider px-4 py-3 first:border-t-0">
          <span className="block text-[0.9375rem]">{external.name}</span>
          <span className="mt-px block text-xs text-muted-foreground">
            Built in. It stands for anyone outside your Funds, has no balance and can&apos;t be changed.
          </span>
        </li>
      )}
      <li>
        <AddRow placeholder="New Fund name" icon="wallet" used={own.map((f) => f.hue)} onAdd={(name, look) => saveAccount(null, { ...look, name, kind })}>
          <Choice label="Kind" value={kind} items={KINDS} onChange={setKind} className="w-32" />
        </AddRow>
      </li>
    </ul>
  );
}

function FundRow({ fund, up, down, order }: { fund: Fund; up: string[] | null; down: string[] | null; order: (ids: string[]) => Promise<string | null> }) {
  const { run, pending, alert } = useAction();
  const [min, setMin] = useState(fund.minBalance ? formatAmountInput(String(fund.minBalance)) : "");
  const save = (patch: Partial<Fund>, done?: string) => run(() => saveAccount(fund.id, patch), done);
  const { nameId, picker, actions } = useRowEdit();
  return (
    <ViewTransition name={`row-${fund.id}`} share="row-move" update="row-move">
      <li className={cn("border-t border-divider px-4 py-3 first:border-t-0", fund.archived && "[&_input]:text-muted-foreground")}>
        <div className="flex items-center gap-2">
          <LookPicker name={fund.name} icon={iconOf(fund, "wallet")} hue={fund.hue} onSave={(patch) => save(patch)} {...picker} />
          <SavedText id={nameId} label="Name" value={fund.name} onSave={(name) => save({ name }, `Renamed to ${name}`)} className="flex-1" />
          <Order name={fund.name} up={up} down={down} run={(ids) => run(() => order(ids))} />
          <RowMenu
            label={`Actions for ${fund.name}`}
            actions={[
              ...actions,
              fund.archived
                ? { label: "Restore", onClick: () => save({ archived: false }, `${fund.name} is back`) }
                : { label: "Archive", onClick: () => save({ archived: true }, `${fund.name} archived`) },
            ]}
          />
        </div>
        {fund.archived && <p className="mb-1 text-xs text-muted-foreground">Archived: hidden from Record and the Overview</p>}
        <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-3">
          <label>
            <span className={sr}>Kind of {fund.name}</span>
            <select
              value={fund.kind}
              disabled={pending}
              onChange={(e) => save({ kind: e.target.value as Kind })}
              className={fieldClass}
            >
              {Object.entries(KINDS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="relative">
            <span className={sr}>Minimum balance for {fund.name}</span>
            <span aria-hidden className="pointer-events-none absolute top-2.5 left-3 text-sm text-muted-foreground">
              Keep
            </span>
            <input
              value={min}
              onChange={(e) => setMin(formatAmountInput(e.target.value))}
              onBlur={() => {
                const value = min.trim() ? parseAmount(min) : 0;
                if (value === null || value < 0) return run(async () => "Enter a minimum like 50rb, or leave it empty");
                if (value !== fund.minBalance) save({ minBalance: value }, `${fund.name} keeps ${formatAmountInput(String(value)) || 0} minimum`);
              }}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Rp 0"
              className={cn(fieldClass, "figure pl-14")}
            />
          </label>
        </div>
        <div className="mt-1">
          <SwitchRow checked={fund.countsAsUsable} disabled={pending} onChange={(countsAsUsable) => save({ countsAsUsable })}>
            Count as usable
          </SwitchRow>
        </div>
        {alert && <div className="mt-2">{alert}</div>}
      </li>
    </ViewTransition>
  );
}

export function BudgetSettings({ budgets }: { budgets: Budget[] }) {
  return (
    <ul className="rounded-panel bg-panel">
      {budgets.map((b) => (
        <BudgetRow
          key={b.id}
          budget={b}
          up={moved(budgets, b.id, -1)}
          down={moved(budgets, b.id, 1)}
        />
      ))}
      <li>
        <AddRow
          placeholder="New Budget name"
          icon="wallet"
          used={budgets.filter((b) => !b.isSystem).map((b) => b.hue)}
          onAdd={(name, look) => saveEnvelope(null, { ...look, name })}
        />
      </li>
    </ul>
  );
}

function BudgetRow({ budget, up, down }: { budget: Budget; up: string[] | null; down: string[] | null }) {
  const { run, pending, alert } = useAction();
  const { nameId, picker, actions } = useRowEdit();
  const [goal, setGoal] = useState(budget.goal ? formatAmountInput(String(budget.goal)) : "");
  const [asking, setAsking] = useState(false);
  const archive = (moveBalance?: boolean) =>
    run(() => archiveEnvelope(budget.id, true, moveBalance), `${budget.name} archived`, () => setAsking(false));
  return (
    <ViewTransition name={`row-${budget.id}`} share="row-move" update="row-move">
      <li className={cn("border-t border-divider py-1.5 pr-1 pl-2 first:border-t-0", budget.archived && "[&_input]:text-muted-foreground")}>
        <div className="flex items-center gap-2">
          <LookPicker
            name={budget.name}
            icon={iconOf(budget, "wallet")}
            hue={budget.hue}
            fixedHue={budget.isSystem ? envelopeHue(budget) : undefined}
            onSave={(patch) => run(() => saveEnvelope(budget.id, patch))}
            {...picker}
          />
          <SavedText
            id={nameId}
            label={`Name of ${budget.name}`}
            value={budget.name}
            onSave={(name) => run(() => saveEnvelope(budget.id, { name }), `Renamed to ${name}`)}
            className="flex-1"
          />
          <Order name={budget.name} up={up} down={down} run={(ids) => run(() => reorder("envelopes", ids))} />
          {/* Unallocated can be renamed and given an icon, but never deleted. */}
          <RowMenu
            label={`Actions for ${budget.name}`}
            actions={
              budget.isSystem
                ? actions
                : [
                    ...actions,
                    budget.archived
                      ? { label: "Restore", onClick: () => run(() => archiveEnvelope(budget.id, false), `${budget.name} is back`) }
                      : { label: "Archive", onClick: () => (budget.held != null ? setAsking(true) : archive()) },
                    { label: "Delete", destructive: true, onClick: () => run(() => deleteEnvelope(budget.id), `Deleted ${budget.name}`) },
                  ]
            }
          />
        </div>
        {budget.archived && <p className="mr-3 mb-1 ml-2 text-xs text-muted-foreground">Archived: hidden from Record, the Plan and the Overview</p>}
        {asking && (
          <div role="alert" className="mt-1 mr-3 mb-2 ml-2 flex flex-col gap-3 rounded-panel bg-secondary/45 p-4">
            <p className="text-[0.9375rem]">
              {budget.name} still holds {formatMoney(budget.held ?? 0)}. Archiving moves it to Unallocated in each Fund that holds it.
              Every Fund total stays the same.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending} onClick={() => archive(true)}>
                Move and archive
              </Button>
              <Button variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
                Keep it
              </Button>
            </div>
          </div>
        )}
        {!budget.isSystem && (
          <div className="mr-3 ml-2">
            <SwitchRow
              checked={!!budget.isSavings}
              disabled={pending}
              onChange={(isSavings) => run(() => saveEnvelope(budget.id, { isSavings }), isSavings ? `${budget.name} is savings` : undefined)}
            >
              Savings Budget
            </SwitchRow>
            {budget.isSavings && (
              <div className="mt-1 mb-2 grid grid-cols-2 gap-2">
                <label className="relative">
                  <span className={sr}>Goal for {budget.name}</span>
                  <span aria-hidden className="pointer-events-none absolute top-2.5 left-3 text-sm text-muted-foreground">
                    Goal
                  </span>
                  <input
                    value={goal}
                    onChange={(e) => setGoal(formatAmountInput(e.target.value))}
                    onBlur={() => {
                      const value = goal.trim() ? parseAmount(goal) : null;
                      if (goal.trim() && (value === null || value <= 0)) return run(async () => "Enter a goal like 5jt, or leave it empty");
                      if (value !== (budget.goal ?? null)) run(() => saveEnvelope(budget.id, { goal: value }), value ? `Goal set for ${budget.name}` : "Goal removed");
                    }}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="None"
                    className={cn(fieldClass, "figure pl-14")}
                  />
                </label>
                <label>
                  <span className={sr}>Goal date for {budget.name}</span>
                  <input
                    type="date"
                    value={budget.goalDate ?? ""}
                    disabled={pending}
                    onChange={(e) => run(() => saveEnvelope(budget.id, { goalDate: e.target.value || null }))}
                    className={fieldClass}
                  />
                </label>
              </div>
            )}
          </div>
        )}
        {alert && <div className="mt-1 mr-3 mb-1.5">{alert}</div>}
      </li>
    </ViewTransition>
  );
}

export function CategorySettings({ categories, budgets }: { categories: Category[]; budgets: Budget[] }) {
  const [kind, setKind] = useState<keyof typeof CATEGORY_KINDS>("expense");
  return (
    <div className="flex flex-col gap-[22px]">
      {(Object.keys(CATEGORY_KINDS) as (keyof typeof CATEGORY_KINDS)[]).map((k) => {
        const list = categories.filter((c) => c.kind === k);
        if (!list.length) return null;
        return (
          <div key={k}>
            <h3 className="mb-2 px-1 text-[0.8125rem] font-medium text-muted-foreground">{CATEGORY_KINDS[k]}</h3>
            <ul className="rounded-panel bg-panel">
              {list.map((c) => (
                <CategoryRow
                  key={c.id}
                  category={c}
                  budgets={budgets}
                  up={moved(categories, c.id, -1, (o) => o.kind === k)}
                  down={moved(categories, c.id, 1, (o) => o.kind === k)}
                />
              ))}
            </ul>
          </div>
        );
      })}
      <ul className="rounded-panel bg-panel">
        <li>
          <AddRow placeholder="New category name" icon="tag" used={categories.map((c) => c.hue)} onAdd={(name, look) => saveCategory(null, { ...look, name, kind })}>
            <Choice label="Kind" value={kind} items={CATEGORY_KINDS} onChange={setKind} className="w-32" />
          </AddRow>
        </li>
      </ul>
    </div>
  );
}

function CategoryRow({ category, budgets, up, down }: { category: Category; budgets: Budget[]; up: string[] | null; down: string[] | null }) {
  const { run, alert } = useAction();
  const unset = category.kind === "expense" && category.subs.filter((s) => !s.defaultEnvelopeId).length;
  const { nameId, picker, actions } = useRowEdit();
  return (
    <ViewTransition name={`row-${category.id}`} share="row-move" update="row-move">
      <li className="border-t border-divider first:border-t-0">
        <details className="disclosure group">
          {/* Open, the header is tinted and its name is set at 500, so the open row stands out. */}
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-panel px-4 py-2 transition-colors hover:bg-accent group-open:bg-accent [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-3">
              <IconBadge icon={iconOf(category, "tag")} hue={hueVar(category.hue)} />
              <span className="min-w-0">
                <span className={cn("block truncate text-[0.9375rem] group-open:font-semibold", category.archived && "text-muted-foreground")}>{category.name}</span>
                <span className="mt-px block text-xs text-muted-foreground">
                  {[
                    `${category.subs.length} ${category.subs.length === 1 ? "subcategory" : "subcategories"}`,
                    unset ? `${unset} without a default Budget` : null,
                    category.archived ? "Archived" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </span>
            <CaretDownIcon weight="fill" aria-hidden className="size-4 shrink-0 text-quiet-control transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-open:rotate-180" />
          </summary>
          <div className="px-4 pt-2 pb-3">
            <span className="text-xs text-muted-foreground">Name</span>
            <div className="flex items-center gap-2">
              <LookPicker
                name={category.name}
                icon={iconOf(category, "tag")}
                hue={category.hue}
                onSave={(patch) => run(() => saveCategory(category.id, patch))}
                {...picker}
              />
              <SavedText
                id={nameId}
                label={`Name of ${category.name}`}
                value={category.name}
                onSave={(name) => run(() => saveCategory(category.id, { name }), `Renamed to ${name}`)}
                className="flex-1"
              />
              <Order name={category.name} up={up} down={down} run={(ids) => run(() => reorder("categories", ids))} />
              <RowMenu
                label={`Actions for ${category.name}`}
                actions={[
                  ...actions,
                  category.archived
                    ? { label: "Restore", onClick: () => run(() => saveCategory(category.id, { archived: false }), `${category.name} is back`) }
                    : { label: "Archive", onClick: () => run(() => saveCategory(category.id, { archived: true }), `${category.name} archived`) },
                ]}
              />
            </div>
            {alert && <div className="mt-2">{alert}</div>}
            <ul className="mt-3 overflow-hidden rounded-field bg-background">
              {category.subs.map((s) => (
                <SubRow key={s.id} sub={s} categoryId={category.id} budgets={budgets} classified={category.kind === "expense"} />
              ))}
              <li>
                <AddRow placeholder="New subcategory" onAdd={(name) => saveSubcategory(null, category.id, { name })} />
              </li>
            </ul>
          </div>
        </details>
      </li>
    </ViewTransition>
  );
}

function SubRow({ sub, categoryId, budgets, classified }: { sub: Category["subs"][number]; categoryId: string; budgets: Budget[]; classified: boolean }) {
  const { run, pending, alert } = useAction();
  const save = (patch: Partial<typeof sub>, done?: string) => run(() => saveSubcategory(sub.id, categoryId, patch), done);
  return (
    <li className="border-t border-divider px-4 py-3 first:border-t-0">
      <SavedText label="Subcategory name" value={sub.name} onSave={(name) => save({ name }, `Renamed to ${name}`)} />
      <div className={cn("mt-3 grid gap-x-2 gap-y-3", classified && "grid-cols-2")}>
        {classified && (
          <label className={labelClass}>
            Usually
            <select
              value={sub.defaultClassification ?? ""}
              disabled={pending}
              onChange={(e) => save({ defaultClassification: (e.target.value || null) as "needs" | "wants" | null })}
              className={fieldClass}
            >
              <option value="">Not set</option>
              <option value="needs">Needs</option>
              <option value="wants">Wants</option>
            </select>
          </label>
        )}
        <label className={labelClass}>
          Default Budget
          <select
            value={sub.defaultEnvelopeId ?? ""}
            disabled={pending}
            onChange={(e) => save({ defaultEnvelopeId: e.target.value || null })}
            className={fieldClass}
          >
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
      </div>
      {alert && <div className="mt-2">{alert}</div>}
    </li>
  );
}
