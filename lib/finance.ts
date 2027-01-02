// SPEC section 4: every balance, budget and analytics formula. Pure: rows in, numbers out.
// Inputs are Drizzle row shapes, so DAL results pass straight through. Money is whole rupiah.
import type {
  accounts,
  borrows,
  cycles,
  planItems,
  reconciliations,
  subcategories,
  transactions,
} from "./db/schema";

type Row<T extends { $inferSelect: unknown }, K extends keyof T["$inferSelect"]> = Pick<T["$inferSelect"], K>;

type Line = Row<typeof transactions, "quantity" | "amount" | "discount">;
type Flow = Line &
  Row<typeof transactions, "type" | "sourceAccountId" | "destAccountId" | "sourceEnvelopeId" | "destEnvelopeId">;
export type Txn = Flow &
  Row<typeof transactions, "isOpening" | "subcategoryId" | "classification" | "tags" | "planItemId"> & {
    borrowId?: string | null;
  };
export type PlanItem = Flow & Row<typeof planItems, "id">;
export type Account = Row<typeof accounts, "id" | "kind" | "minBalance" | "countsAsUsable">;
export type Subcategory = Row<typeof subcategories, "id" | "categoryId">;
export type Reconciliation = Row<typeof reconciliations, "accountId" | "countedBalance" | "countedAt">;
export type Borrow = Row<typeof borrows, "lender" | "lendee" | "amount" | "settled">;

/** round(quantity * amount - discount), rounding half away from zero like Postgres numeric. */
export function lineTotal({ quantity, amount, discount }: Line) {
  // quantity has 3 decimals, so scaling by 1000 keeps the arithmetic in exact integers.
  const milli = Math.round(Number(quantity) * 1000) * amount - discount * 1000;
  return Math.sign(milli) * Math.round(Math.abs(milli) / 1000);
}

const isSpend = (t: Flow) => t.type === "expense" || t.type === "saving";
/** A saving into one of your own Funds keeps the money: it moves into a savings Budget instead of leaving. */
const kept = (t: Flow, own: Set<string>) => t.type === "saving" && own.has(t.destAccountId);
const ownIds = (accts: Account[]) => new Set(accts.filter((a) => a.kind !== "external").map((a) => a.id));
/** Money a borrow moved: it leaves or reaches Funds and Budgets but is neither spending nor income. */
const isLoan = (t: { borrowId?: string | null }) => !!t.borrowId;

/** Totals and row counts per key. */
export function tally<T extends Line, K>(rows: T[], key: (row: T) => K) {
  const out = new Map<K, { total: number; count: number }>();
  for (const row of rows) {
    const k = key(row);
    const entry = out.get(k) ?? { total: 0, count: 0 };
    entry.total += lineTotal(row);
    entry.count += 1;
    out.set(k, entry);
  }
  return out;
}

// Opening rows carry last cycle's balance into their destination, whatever their type.
function accountDelta(t: Txn, id: string) {
  const total = lineTotal(t);
  if (t.isOpening) return t.destAccountId === id ? total : 0;
  const into = t.destAccountId === id;
  const outOf = t.sourceAccountId === id;
  if (t.type === "income") return into ? total : 0;
  // A saving into External never reaches a balance, so it only leaves; into your own Fund it moves.
  if (t.type === "transfer" || t.type === "saving") return into === outOf ? 0 : into ? total : -total;
  return outOf ? -total : 0;
}

/** Balance per non-external account. */
export function accountBalances(accts: Account[], txns: Txn[]) {
  return new Map(
    accts
      .filter((a) => a.kind !== "external")
      .map((a) => [a.id, txns.reduce((sum, t) => sum + accountDelta(t, a.id), 0)]),
  );
}

export function totalFunds(balances: Map<string, number>) {
  return [...balances.values()].reduce((sum, b) => sum + b, 0);
}

export function usableFunds(accts: Account[], balances: Map<string, number>) {
  return accts
    .filter((a) => a.countsAsUsable && balances.has(a.id))
    .reduce((sum, a) => sum + balances.get(a.id)! - a.minBalance, 0);
}

/**
 * Balance after each row, in the order given: income (and opening rows) add, expense and saving
 * subtract, transfers change nothing unless they cross into or out of a savings Budget: a move out
 * (a withdrawal) adds and a move in subtracts, like Usable funds. Callers order transactions by
 * date then created_at, and plan items by sort_no, which gives the plan's Expected Funds.
 */
export function runningBalance(rows: (Flow & { isOpening?: boolean })[], savingsIds = new Set<string>()) {
  let balance = 0;
  return rows.map((t) => {
    if (t.isOpening || t.type === "income") balance += lineTotal(t);
    else if (isSpend(t)) balance -= lineTotal(t);
    else if (t.type === "transfer") {
      const from = savingsIds.has(t.sourceEnvelopeId ?? "");
      const into = savingsIds.has(t.destEnvelopeId ?? "");
      if (from !== into) balance += from ? lineTotal(t) : -lineTotal(t);
    }
    return balance;
  });
}

/** The plan's last Expected Funds value. */
export const projectedRemainder = (plan: PlanItem[], savingsIds?: Set<string>) => runningBalance(plan, savingsIds).at(-1) ?? 0;

export type EnvelopeBalance = {
  planned: number;
  allocated: number;
  spent: number;
  movedOut: number;
  remaining: number;
  /** spent / allocated, null when nothing was allocated. */
  used: number | null;
  overBudget: boolean;
};

/**
 * Per envelope id. Rows with a null envelope are not counted: the write path fills in
 * Unallocated (SPEC section 3).
 */
export function envelopeBalances(envelopeIds: string[], txns: Txn[], plan: PlanItem[], accts: Account[]) {
  const own = ownIds(accts);
  // A transfer within one envelope (between accounts) neither adds nor moves money out.
  const crosses = (t: Flow) => t.sourceEnvelopeId !== t.destEnvelopeId;
  const moves = (t: Txn) => (t.type === "transfer" || kept(t, own)) && crosses(t);
  return new Map(
    envelopeIds.map((id): [string, EnvelopeBalance] => {
      const sum = (rows: Flow[]) => rows.reduce((s, t) => s + lineTotal(t), 0);
      const planned = sum(plan.filter((p) => isSpend(p) && p.sourceEnvelopeId === id));
      // Net of moves between Budgets, so moving money in and back out doesn't inflate it.
      const allocated =
        sum(txns.filter((t) => t.destEnvelopeId === id && (t.isOpening || t.type === "income" || moves(t)))) -
        sum(txns.filter((t) => !t.isOpening && t.sourceEnvelopeId === id && moves(t)));
      const spent = sum(txns.filter((t) => !t.isOpening && !isLoan(t) && isSpend(t) && !kept(t, own) && t.sourceEnvelopeId === id));
      // What left through borrows: lent out, not spent.
      const movedOut = sum(txns.filter((t) => !t.isOpening && t.sourceEnvelopeId === id && isLoan(t) && isSpend(t)));
      const remaining = allocated - spent - movedOut;
      return [
        id,
        { planned, allocated, spent, movedOut, remaining, used: allocated > 0 ? spent / allocated : null, overBudget: remaining < 0 },
      ];
    }),
  );
}

/**
 * counted − computed per counted account (latest count wins), in total, and over usable accounts.
 * `balances` are the computed balances to compare against.
 */
export function reconcile(accts: Account[], balances: Map<string, number>, counts: Reconciliation[]) {
  const latest = new Map<string, Reconciliation>();
  for (const c of counts) {
    const seen = latest.get(c.accountId);
    if (!seen || c.countedAt > seen.countedAt) latest.set(c.accountId, c);
  }
  const usable = new Set(accts.filter((a) => a.countsAsUsable).map((a) => a.id));
  const rows = [...latest.values()].map((c) => {
    const computed = balances.get(c.accountId) ?? 0;
    return { accountId: c.accountId, counted: c.countedBalance, computed, difference: c.countedBalance - computed };
  });
  const sum = (rs: typeof rows) => rs.reduce((s, r) => s + r.difference, 0);
  return { rows, total: sum(rows), usable: sum(rows.filter((r) => usable.has(r.accountId))) };
}

/** Days in a cycle, both ends included. */
export function cycleDays({ startDate, endDate }: Row<typeof cycles, "startDate" | "endDate">) {
  return (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1;
}

function rates({ total: spent, count: times }: { total: number; count: number }, weeks: number) {
  return {
    spent,
    times,
    avgTimesPerWeek: times / weeks,
    avgPerSpend: times ? spent / times : 0,
    spentPerWeek: spent / weeks,
  };
}

const categoryOf = (subs: Subcategory[]) => {
  const map = new Map(subs.map((s) => [s.id, s.categoryId]));
  return (t: Txn) => (t.subcategoryId ? (map.get(t.subcategoryId) ?? null) : null);
};

/**
 * Expense and saving rows by classification, then category. A null categoryId is Uncategorised;
 * a null classification groups rows left unclassified (saving subcategories have no default).
 */
export function needsVsWants(txns: Txn[], subs: Subcategory[], days: number) {
  const weeks = days / 7;
  const category = categoryOf(subs);
  const spend = txns.filter((t) => !t.isOpening && !isLoan(t) && isSpend(t));
  return [...tally(spend, (t) => t.classification)].map(([classification, totals]) => ({
    classification,
    categories: [...tally(spend.filter((t) => t.classification === classification), category)].map(
      ([categoryId, c]) => ({ categoryId, ...rates(c, weeks) }),
    ),
    total: rates(totals, weeks),
  }));
}

/** Expense totals and counts per category, drilled down per subcategory, optionally for one tag. */
export function subcategoryAnalysis(txns: Txn[], subs: Subcategory[], tag?: string) {
  const category = categoryOf(subs);
  const rows = txns.filter((t) => !t.isOpening && !isLoan(t) && t.type === "expense" && (!tag || t.tags.includes(tag)));
  return [...tally(rows, category)].map(([categoryId, c]) => ({
    categoryId,
    ...c,
    subcategories: [...tally(rows.filter((t) => category(t) === categoryId), (t) => t.subcategoryId)].map(
      ([subcategoryId, s]) => ({ subcategoryId, ...s }),
    ),
  }));
}

/** variance = planned − actual, so a positive variance is money not yet used. */
export function planVsActual(envelopeIds: string[], plan: PlanItem[], txns: Txn[], accts: Account[]) {
  const linked = tally(
    txns.filter((t) => !t.isOpening && t.planItemId),
    (t) => t.planItemId,
  );
  const envelopes = envelopeBalances(envelopeIds, txns, plan, accts);
  return {
    items: plan.map((p) => {
      const planned = lineTotal(p);
      const actual = linked.get(p.id)?.total ?? 0;
      return { planItemId: p.id, planned, actual, variance: planned - actual };
    }),
    envelopes: envelopeIds.map((id) => {
      const { planned, spent: actual } = envelopes.get(id)!;
      return { envelopeId: id, planned, actual, variance: planned - actual };
    }),
  };
}

/**
 * Net per person over unsettled rows; the person is whichever of lender and lendee is not `self`.
 * settled is true once the net reaches 0, when the rows can be marked settled.
 */
export function borrowBalances(rows: Borrow[], self: string) {
  const net = new Map<string, number>();
  for (const b of rows.filter((r) => !r.settled)) {
    const person = b.lender === self ? b.lendee : b.lender;
    net.set(person, (net.get(person) ?? 0) + b.amount);
  }
  return [...net].map(([person, amount]) => ({ person, net: amount, settled: amount === 0 }));
}

/**
 * Balance per Fund and Budget pair, keyed `account|envelope`, using the same rules as
 * accountBalances. Summed over a Fund it gives that Fund's balance; over a Budget, its remaining.
 * Close cycle carries each non-zero pair into the next cycle as an opening row.
 */
export function pairBalances(accts: Account[], txns: Txn[]) {
  const own = ownIds(accts);
  const out = new Map<string, number>();
  const add = (account: string, envelope: string | null, amount: number) => {
    if (!own.has(account)) return;
    const key = `${account}|${envelope ?? ""}`;
    out.set(key, (out.get(key) ?? 0) + amount);
  };
  for (const t of txns) {
    const total = lineTotal(t);
    if (t.isOpening || t.type === "income") add(t.destAccountId, t.destEnvelopeId, total);
    else if (isSpend(t) && !kept(t, own)) add(t.sourceAccountId, t.sourceEnvelopeId, -total);
    else {
      add(t.sourceAccountId, t.sourceEnvelopeId, -total);
      add(t.destAccountId, t.destEnvelopeId, total);
    }
  }
  return out;
}

/** Expense total per day of the cycle, in date order, with zero for days nothing was spent. */
export function dailySpending(txns: (Txn & { date: string })[], cycle: Row<typeof cycles, "startDate" | "endDate">) {
  const byDate = tally(
    txns.filter((t) => !t.isOpening && !isLoan(t) && t.type === "expense"),
    (t) => t.date,
  );
  return Array.from({ length: cycleDays(cycle) }, (_, i) => {
    const date = new Date(Date.parse(cycle.startDate) + i * 86_400_000).toISOString().slice(0, 10);
    return { date, total: byDate.get(date)?.total ?? 0 };
  });
}

/**
 * What is still owed on each of one person's open rows, by id. Rows on the side of the balance
 * are debts; rows the other way pay them off oldest first, the same order repaySplit uses.
 */
export function owedPerRow(rows: Row<typeof borrows, "id" | "amount" | "date">[]) {
  const side = Math.sign(rows.reduce((s, r) => s + r.amount, 0));
  let paid = rows.filter((r) => Math.sign(r.amount) === -side).reduce((s, r) => s + Math.abs(r.amount), 0);
  const out = new Map<string, number>();
  if (!side) return out;
  for (const r of rows.filter((r) => Math.sign(r.amount) === side).sort((a, b) => a.date.localeCompare(b.date))) {
    const covered = Math.min(paid, Math.abs(r.amount));
    paid -= covered;
    if (Math.abs(r.amount) > covered) out.set(r.id, Math.abs(r.amount) - covered);
  }
  return out;
}

/**
 * What the Paid back action sends for one borrow item, minus the date: the opposite way, through
 * the same Fund and back into (or out of) its own Budget, for what is still owed on it (`max`).
 */
export function paybackOf(
  row: { item: string; amount: number; fundId: string | null; envelopeId: string | null },
  person: string,
  max: number,
) {
  const amount = Math.min(Math.abs(row.amount), max);
  const out = row.amount > 0;
  const envelopeId = row.fundId ? row.envelopeId : null;
  return {
    person,
    direction: out ? ("in" as const) : ("out" as const),
    item: `Paid back: ${row.item}`,
    amount,
    sourceAccountId: row.fundId,
    envelopeId,
    ...(out && row.fundId ? { splits: [{ envelopeId, amount }] } : {}),
  };
}

/**
 * Splits a repayment of `amount` back over the Budgets the money was lent from: open loans
 * (positive rows) oldest first, after taking off what was already repaid (negative rows).
 * A null envelope is Unallocated; anything beyond what is owed goes there too.
 */
export function repaySplit(rows: Row<typeof borrows, "amount" | "date" | "envelopeId">[], amount: number) {
  let repaid = -rows.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0);
  let left = amount;
  const out = new Map<string | null, number>();
  const add = (envelopeId: string | null, n: number) => n > 0 && out.set(envelopeId, (out.get(envelopeId) ?? 0) + n);
  for (const r of rows.filter((r) => r.amount > 0).sort((a, b) => a.date.localeCompare(b.date))) {
    const owed = r.amount - Math.min(repaid, r.amount);
    repaid -= r.amount - owed;
    const take = Math.min(owed, left);
    add(r.envelopeId, take);
    left -= take;
  }
  add(null, left);
  return [...out].map(([envelopeId, amount]) => ({ envelopeId, amount }));
}

/** What savings Budgets hold in Funds that count as usable, so Usable funds can leave it out. */
export function savingsHeld(accts: Account[], pairs: Map<string, number>, savingsIds: Set<string>) {
  const usable = new Set(accts.filter((a) => a.countsAsUsable).map((a) => a.id));
  let held = 0;
  for (const [key, value] of pairs) {
    const [account, envelope] = key.split("|");
    if (usable.has(account) && savingsIds.has(envelope)) held += value;
  }
  return Math.max(0, held);
}

/**
 * Money saved and withdrawn over a cycle. Saved: every saving record, plus Budget moves into a
 * savings Budget from one that isn't. Withdrawn: moves the other way. Spending from a savings
 * Budget (paying the tuition) is what it was saved for, so it counts as neither.
 */
export function savingsFlow(txns: (Flow & { isOpening?: boolean; borrowId?: string | null })[], savingsIds: Set<string>) {
  let saved = 0;
  let withdrawn = 0;
  for (const t of txns) {
    if (t.isOpening || isLoan(t)) continue;
    const from = savingsIds.has(t.sourceEnvelopeId ?? "");
    const into = savingsIds.has(t.destEnvelopeId ?? "");
    if (t.type === "saving") saved += lineTotal(t);
    else if (t.type === "transfer" && into && !from) saved += lineTotal(t);
    else if (t.type === "transfer" && from && !into) withdrawn += lineTotal(t);
  }
  return { saved, withdrawn };
}

/**
 * Progress toward a savings goal and, with a target date, about how much to save each month to
 * reach it. Cycles follow pay day, so months are the honest unit. Past the date, perMonth is what's left.
 */
export function goalPace(goal: number, held: number, goalDate: string | null, date: string) {
  const left = Math.max(0, goal - held);
  const progress = goal > 0 ? Math.min(1, Math.max(0, held) / goal) : 0;
  if (!goalDate) return { left, progress, months: null, perMonth: null, pastDue: false };
  const [y1, m1, d1] = date.split("-").map(Number);
  const [y2, m2, d2] = goalDate.split("-").map(Number);
  const months = (y2 - y1) * 12 + (m2 - m1) + (d2 >= d1 ? 0 : -1);
  const pastDue = goalDate < date && left > 0;
  return { left, progress, months: Math.max(0, months), perMonth: Math.ceil(left / Math.max(1, months)), pastDue };
}

/**
 * Close cycle's carry-over without split Budgets. When a Budget has money in one Fund and is below
 * zero in another (it was spent from a Fund that didn't hold it), the negative pairs are paid back
 * from the positive ones, largest first, and each Fund's Unallocated takes up the difference. Every
 * Budget total and every Fund total stays the same. A Budget below zero overall keeps what's left
 * of its overspend; Unallocated itself is never combined. Returns the new pairs and the Budgets combined.
 */
export function combineSplits(pairs: Map<string, number>, unallocatedId: string) {
  const out = new Map(pairs);
  const combined: string[] = [];
  const add = (key: string, n: number) => out.set(key, (out.get(key) ?? 0) + n);
  const byBudget = new Map<string, { account: string; amount: number }[]>();
  for (const [key, amount] of pairs) {
    const [account, envelope] = key.split("|");
    if (!envelope || envelope === unallocatedId || !amount) continue;
    byBudget.set(envelope, [...(byBudget.get(envelope) ?? []), { account, amount }]);
  }
  for (const [envelope, rows] of byBudget) {
    const pos = rows.filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount);
    const neg = rows.filter((r) => r.amount < 0).sort((a, b) => a.amount - b.amount);
    if (!pos.length || !neg.length) continue;
    const left = Math.min(pos.reduce((s, r) => s + r.amount, 0), -neg.reduce((s, r) => s + r.amount, 0));
    combined.push(envelope);
    // Same amount leaves the positive side and fills the negative side, through each Fund's Unallocated.
    for (const [side, sign] of [[pos, -1], [neg, 1]] as const) {
      let rest = left;
      for (const r of side) {
        const take = Math.min(rest, Math.abs(r.amount));
        if (!take) break;
        add(`${r.account}|${envelope}`, sign * take);
        add(`${r.account}|${unallocatedId}`, -sign * take);
        rest -= take;
      }
    }
  }
  return { pairs: out, combined };
}
