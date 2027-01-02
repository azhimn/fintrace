import { describe, expect, it } from "vitest";
import {
  type Account,
  type PlanItem,
  type Txn,
  accountBalances,
  borrowBalances,
  combineSplits,
  owedPerRow,
  paybackOf,
  repaySplit,
  cycleDays,
  dailySpending,
  envelopeBalances,
  goalPace,
  lineTotal,
  needsVsWants,
  pairBalances,
  planVsActual,
  projectedRemainder,
  reconcile,
  runningBalance,
  savingsFlow,
  savingsHeld,
  subcategoryAnalysis,
  totalFunds,
  usableFunds,
} from "./finance";

// Fixture cycle 25 Sep – 22 Oct 2026: 28 days, so exactly 4 weeks.
const cycle = { startDate: "2026-09-25", endDate: "2026-10-22" };

const accounts: Account[] = [
  { id: "cash", kind: "cash", minBalance: 0, countsAsUsable: true },
  { id: "mandiri", kind: "bank", minBalance: 37_000, countsAsUsable: true },
  { id: "jago", kind: "bank", minBalance: 0, countsAsUsable: true },
  { id: "dana", kind: "e_wallet", minBalance: 0, countsAsUsable: false },
  { id: "external", kind: "external", minBalance: 0, countsAsUsable: false },
];
const envelopes = ["unallocated", "meal", "fuel", "wants", "investment"];
const subcategories = [
  { id: "meal", categoryId: "food" },
  { id: "coffee", categoryId: "food" },
  { id: "fuel", categoryId: "transport" },
  { id: "parking", categoryId: "transport" },
  { id: "emergency", categoryId: "saving" },
];

const row = (r: Partial<Txn> & Pick<Txn, "type" | "sourceAccountId" | "destAccountId" | "amount">): Txn => ({
  quantity: "1",
  discount: 0,
  sourceEnvelopeId: null,
  destEnvelopeId: null,
  isOpening: false,
  subcategoryId: null,
  classification: null,
  tags: [],
  planItemId: null,
  ...r,
});

// In date order, as the DAL returns them.
const txns: Txn[] = [
  row({ type: "income", sourceAccountId: "external", destAccountId: "jago", destEnvelopeId: "unallocated", amount: 500_000, isOpening: true }),
  row({ type: "income", sourceAccountId: "external", destAccountId: "cash", destEnvelopeId: "meal", amount: 100_000, isOpening: true }),
  row({ type: "income", sourceAccountId: "external", destAccountId: "dana", destEnvelopeId: "wants", amount: 50_000, isOpening: true }),
  row({ type: "income", sourceAccountId: "external", destAccountId: "mandiri", destEnvelopeId: "unallocated", amount: 3_789_316, planItemId: "p-salary" }),
  // Account move inside Unallocated.
  row({ type: "transfer", sourceAccountId: "mandiri", sourceEnvelopeId: "unallocated", destAccountId: "jago", destEnvelopeId: "unallocated", amount: 1_000_000 }),
  // Allocations: same account, different envelope.
  row({ type: "transfer", sourceAccountId: "jago", sourceEnvelopeId: "unallocated", destAccountId: "jago", destEnvelopeId: "meal", amount: 600_000 }),
  row({ type: "transfer", sourceAccountId: "jago", sourceEnvelopeId: "unallocated", destAccountId: "jago", destEnvelopeId: "fuel", amount: 200_000 }),
  row({ type: "transfer", sourceAccountId: "mandiri", sourceEnvelopeId: "unallocated", destAccountId: "mandiri", destEnvelopeId: "wants", amount: 300_000 }),
  row({ type: "expense", sourceAccountId: "jago", sourceEnvelopeId: "meal", destAccountId: "external", amount: 25_000, quantity: "2", discount: 5_000, subcategoryId: "meal", classification: "needs", planItemId: "p-meal" }),
  row({ type: "expense", sourceAccountId: "cash", sourceEnvelopeId: "meal", destAccountId: "external", amount: 30_000, subcategoryId: "meal", classification: "needs", planItemId: "p-meal" }),
  row({ type: "expense", sourceAccountId: "jago", sourceEnvelopeId: "fuel", destAccountId: "external", amount: 10_000, quantity: "2.345", subcategoryId: "fuel", classification: "needs", planItemId: "p-fuel" }),
  row({ type: "expense", sourceAccountId: "mandiri", sourceEnvelopeId: "wants", destAccountId: "external", amount: 35_000, subcategoryId: "coffee", classification: "wants", tags: ["with friends"], planItemId: "p-coffee" }),
  // Uncategorised.
  row({ type: "expense", sourceAccountId: "mandiri", sourceEnvelopeId: "wants", destAccountId: "external", amount: 15_000, classification: "wants" }),
  row({ type: "saving", sourceAccountId: "mandiri", sourceEnvelopeId: "unallocated", destAccountId: "external", destEnvelopeId: "investment", amount: 500_000, subcategoryId: "emergency", planItemId: "p-emergency" }),
  // Account move inside Meal.
  row({ type: "transfer", sourceAccountId: "jago", sourceEnvelopeId: "meal", destAccountId: "cash", destEnvelopeId: "meal", amount: 50_000 }),
  // 0,5 × 3.001 = 1.500,5 rounds to 1.501.
  row({ type: "expense", sourceAccountId: "cash", sourceEnvelopeId: "fuel", destAccountId: "external", amount: 3_001, quantity: "0.5", subcategoryId: "parking", classification: "needs" }),
];

const plan: PlanItem[] = [
  { id: "p-salary", type: "income", sourceAccountId: "external", destAccountId: "mandiri", sourceEnvelopeId: null, destEnvelopeId: "unallocated", quantity: "1", amount: 3_789_316, discount: 0 },
  { id: "p-meal", type: "expense", sourceAccountId: "jago", destAccountId: "external", sourceEnvelopeId: "meal", destEnvelopeId: null, quantity: "28", amount: 25_000, discount: 0 },
  { id: "p-fuel", type: "expense", sourceAccountId: "jago", destAccountId: "external", sourceEnvelopeId: "fuel", destEnvelopeId: null, quantity: "1", amount: 200_000, discount: 0 },
  { id: "p-coffee", type: "expense", sourceAccountId: "mandiri", destAccountId: "external", sourceEnvelopeId: "wants", destEnvelopeId: null, quantity: "4", amount: 35_000, discount: 10_000 },
  { id: "p-alloc", type: "transfer", sourceAccountId: "jago", destAccountId: "jago", sourceEnvelopeId: "unallocated", destEnvelopeId: "meal", quantity: "1", amount: 700_000, discount: 0 },
  { id: "p-emergency", type: "saving", sourceAccountId: "mandiri", destAccountId: "external", sourceEnvelopeId: "unallocated", destEnvelopeId: null, quantity: "1", amount: 500_000, discount: 0 },
];

const balances = accountBalances(accounts, txns);
const TOTAL = 3_789_365;

describe("lineTotal", () => {
  it("is round(quantity × amount − discount), half away from zero", () => {
    expect(lineTotal({ quantity: "2", amount: 25_000, discount: 5_000 })).toBe(45_000);
    expect(lineTotal({ quantity: "2.345", amount: 10_000, discount: 0 })).toBe(23_450);
    expect(lineTotal({ quantity: "0.5", amount: 3_001, discount: 0 })).toBe(1_501);
    expect(lineTotal({ quantity: "0.5", amount: 1, discount: 1 })).toBe(-1);
    expect(lineTotal({ quantity: "1.001", amount: 999, discount: 0 })).toBe(1_000);
  });
});

describe("account balances", () => {
  it("applies opening, income, transfers, expenses and savings", () => {
    expect(Object.fromEntries(balances)).toEqual({
      cash: 100_000 - 30_000 + 50_000 - 1_501,
      mandiri: 3_789_316 - 1_000_000 - 35_000 - 15_000 - 500_000,
      jago: 500_000 + 1_000_000 - 45_000 - 23_450 - 50_000,
      dana: 50_000,
    });
  });

  it("gives External no balance", () => {
    expect(balances.has("external")).toBe(false);
  });

  it("takes a saving to External out of its Fund, and keeps one into your own Fund", () => {
    const out = row({ type: "saving", sourceAccountId: "mandiri", destAccountId: "external", amount: 1_000 });
    const kept = row({ type: "saving", sourceAccountId: "jago", destAccountId: "jago", destEnvelopeId: "investment", amount: 1_000 });
    expect(Object.fromEntries(accountBalances(accounts, [out, kept]))).toMatchObject({ mandiri: -1_000, jago: 0 });
  });
});

describe("total and usable funds", () => {
  it("sums non-external balances", () => {
    expect(totalFunds(balances)).toBe(TOTAL);
  });

  it("sums usable accounts above their minimum balance", () => {
    expect(usableFunds(accounts, balances)).toBe(118_499 + 2_239_316 - 37_000 + 1_381_550);
  });
});

describe("running balance", () => {
  it("adds income, subtracts spending and ignores transfers", () => {
    const run = runningBalance(txns);
    expect(run.slice(0, 5)).toEqual([500_000, 600_000, 650_000, 4_439_316, 4_439_316]);
    expect(run.at(-1)).toBe(TOTAL);
  });

  it("gives the plan's Expected Funds and projected remainder", () => {
    expect(runningBalance(plan)).toEqual([3_789_316, 3_089_316, 2_889_316, 2_759_316, 2_759_316, 2_259_316]);
    expect(projectedRemainder(plan)).toBe(2_259_316);
    expect(projectedRemainder([])).toBe(0);
  });

  it("adds a withdrawal from a savings Budget and subtracts a move into one", () => {
    const savings = new Set(["tuition"]);
    const move = (from: string, to: string, amount: number) =>
      row({ type: "transfer", sourceAccountId: "jago", destAccountId: "jago", sourceEnvelopeId: from, destEnvelopeId: to, amount });
    const rows = [
      row({ type: "income", sourceAccountId: "external", destAccountId: "jago", amount: 1_000 }),
      move("tuition", "meal", 300),
      move("meal", "tuition", 100),
      move("meal", "transport", 50),
      move("tuition", "tuition", 20),
    ];
    expect(runningBalance(rows, savings)).toEqual([1_000, 1_300, 1_200, 1_200, 1_200]);
    expect(runningBalance(rows)).toEqual([1_000, 1_000, 1_000, 1_000, 1_000]);
  });
});

describe("envelope balances", () => {
  const envs = envelopeBalances(envelopes, txns, plan, accounts);

  it("computes planned, allocated (net of moves between Budgets), spent and remaining", () => {
    expect(envs.get("unallocated")).toEqual({
      planned: 500_000,
      allocated: 500_000 + 3_789_316 - 1_100_000,
      spent: 500_000,
      movedOut: 0,
      remaining: 2_689_316,
      used: 500_000 / 3_189_316,
      overBudget: false,
    });
    expect(envs.get("meal")).toMatchObject({ planned: 700_000, allocated: 700_000, spent: 75_000, movedOut: 0, remaining: 625_000 });
    expect(envs.get("fuel")).toMatchObject({ planned: 200_000, allocated: 200_000, spent: 24_951, remaining: 175_049 });
    expect(envs.get("wants")).toMatchObject({ planned: 130_000, allocated: 350_000, spent: 50_000, remaining: 300_000 });
  });

  it("ignores a saving's destination envelope", () => {
    expect(envs.get("investment")).toEqual({ planned: 0, allocated: 0, spent: 0, movedOut: 0, remaining: 0, used: null, overBudget: false });
  });

  it("adds up to total funds", () => {
    expect([...envs.values()].reduce((s, e) => s + e.remaining, 0)).toBe(TOTAL);
  });

  it("subtracts transfers out and flags overspending", () => {
    const over = envelopeBalances(["fuel"], [
      ...txns,
      row({ type: "transfer", sourceAccountId: "jago", sourceEnvelopeId: "fuel", destAccountId: "jago", destEnvelopeId: "meal", amount: 100_000 }),
      row({ type: "expense", sourceAccountId: "jago", sourceEnvelopeId: "fuel", destAccountId: "external", amount: 80_000 }),
    ], [], accounts).get("fuel")!;
    expect(over).toMatchObject({ allocated: 100_000, movedOut: 0, remaining: -4_951, overBudget: true });
  });
  it("counts money lent out as moved out, not spent", () => {
    const lent = envelopeBalances(["meal"], [
      ...txns,
      row({ type: "expense", sourceAccountId: "jago", sourceEnvelopeId: "meal", destAccountId: "external", amount: 40_000, borrowId: "b1" }),
    ], [], accounts).get("meal")!;
    expect(lent).toMatchObject({ spent: 75_000, movedOut: 40_000, remaining: 585_000 });
  });
});

describe("repay split", () => {
  const lent = [
    { amount: 130_000, date: "2026-12-18", envelopeId: "meal" },
    { amount: 300_000, date: "2026-12-03", envelopeId: null },
    { amount: 250_000, date: "2026-12-10", envelopeId: "rent" },
  ];

  it("pays the oldest loans back first", () => {
    expect(repaySplit(lent, 500_000)).toEqual([
      { envelopeId: null, amount: 300_000 },
      { envelopeId: "rent", amount: 200_000 },
    ]);
  });

  it("skips what was already repaid and sends any extra to Unallocated", () => {
    expect(repaySplit([...lent, { amount: -350_000, date: "2026-12-20", envelopeId: null }], 400_000)).toEqual([
      { envelopeId: "rent", amount: 200_000 },
      { envelopeId: "meal", amount: 130_000 },
      { envelopeId: null, amount: 70_000 },
    ]);
  });
});

describe("reconcile", () => {
  const counts = [
    { accountId: "mandiri", countedBalance: 1_000_000, countedAt: new Date("2026-10-01T10:00:00Z") },
    { accountId: "mandiri", countedBalance: 2_240_000, countedAt: new Date("2026-10-20T10:00:00Z") },
    { accountId: "cash", countedBalance: 118_000, countedAt: new Date("2026-10-20T10:00:00Z") },
    { accountId: "dana", countedBalance: 49_000, countedAt: new Date("2026-10-20T10:00:00Z") },
  ];

  it("gives counted − computed per account, in total and for usable accounts", () => {
    const result = reconcile(accounts, balances, counts);
    expect(result.rows).toEqual([
      { accountId: "mandiri", counted: 2_240_000, computed: 2_239_316, difference: 684 },
      { accountId: "cash", counted: 118_000, computed: 118_499, difference: -499 },
      { accountId: "dana", counted: 49_000, computed: 50_000, difference: -1_000 },
    ]);
    expect(result.total).toBe(-815);
    expect(result.usable).toBe(185);
  });
});

describe("needs vs wants", () => {
  it("groups expense and saving by classification and category", () => {
    expect(cycleDays(cycle)).toBe(28);
    const [needs, wants, unclassified] = needsVsWants(txns, subcategories, cycleDays(cycle));
    expect(needs.classification).toBe("needs");
    expect(needs.categories).toEqual([
      { categoryId: "food", spent: 75_000, times: 2, avgTimesPerWeek: 0.5, avgPerSpend: 37_500, spentPerWeek: 18_750 },
      { categoryId: "transport", spent: 24_951, times: 2, avgTimesPerWeek: 0.5, avgPerSpend: 12_475.5, spentPerWeek: 6_237.75 },
    ]);
    expect(needs.total).toEqual({ spent: 99_951, times: 4, avgTimesPerWeek: 1, avgPerSpend: 24_987.75, spentPerWeek: 24_987.75 });

    expect(wants.classification).toBe("wants");
    expect(wants.categories.map((c) => [c.categoryId, c.spent, c.times])).toEqual([
      ["food", 35_000, 1],
      [null, 15_000, 1], // Uncategorised
    ]);
    expect(wants.total).toMatchObject({ spent: 50_000, times: 2 });

    expect(unclassified.classification).toBeNull();
    expect(unclassified.categories.map((c) => [c.categoryId, c.spent])).toEqual([["saving", 500_000]]);
  });

  it("returns no groups without spending", () => {
    expect(needsVsWants([], subcategories, 28)).toEqual([]);
  });
});

describe("subcategory analysis", () => {
  it("totals expenses per category and subcategory", () => {
    expect(subcategoryAnalysis(txns, subcategories)).toEqual([
      { categoryId: "food", total: 110_000, count: 3, subcategories: [{ subcategoryId: "meal", total: 75_000, count: 2 }, { subcategoryId: "coffee", total: 35_000, count: 1 }] },
      { categoryId: "transport", total: 24_951, count: 2, subcategories: [{ subcategoryId: "fuel", total: 23_450, count: 1 }, { subcategoryId: "parking", total: 1_501, count: 1 }] },
      { categoryId: null, total: 15_000, count: 1, subcategories: [{ subcategoryId: null, total: 15_000, count: 1 }] },
    ]);
  });

  it("filters by tag", () => {
    expect(subcategoryAnalysis(txns, subcategories, "with friends")).toEqual([
      { categoryId: "food", total: 35_000, count: 1, subcategories: [{ subcategoryId: "coffee", total: 35_000, count: 1 }] },
    ]);
  });
});

describe("plan vs actual", () => {
  const result = planVsActual(envelopes, plan, txns, accounts);

  it("compares each plan item with its linked transactions", () => {
    expect(result.items).toEqual([
      { planItemId: "p-salary", planned: 3_789_316, actual: 3_789_316, variance: 0 },
      { planItemId: "p-meal", planned: 700_000, actual: 75_000, variance: 625_000 },
      { planItemId: "p-fuel", planned: 200_000, actual: 23_450, variance: 176_550 },
      { planItemId: "p-coffee", planned: 130_000, actual: 35_000, variance: 95_000 },
      { planItemId: "p-alloc", planned: 700_000, actual: 0, variance: 700_000 },
      { planItemId: "p-emergency", planned: 500_000, actual: 500_000, variance: 0 },
    ]);
  });

  it("compares planned and actual spending per envelope", () => {
    expect(result.envelopes).toEqual([
      { envelopeId: "unallocated", planned: 500_000, actual: 500_000, variance: 0 },
      { envelopeId: "meal", planned: 700_000, actual: 75_000, variance: 625_000 },
      { envelopeId: "fuel", planned: 200_000, actual: 24_951, variance: 175_049 },
      { envelopeId: "wants", planned: 130_000, actual: 50_000, variance: 80_000 },
      { envelopeId: "investment", planned: 0, actual: 0, variance: 0 },
    ]);
  });
});

describe("borrows", () => {
  it("nets unsettled rows per person and marks a zero net settled", () => {
    const rows = [
      { lender: "Me", lendee: "Budi", amount: 100_000, settled: false },
      { lender: "Budi", lendee: "Me", amount: -100_000, settled: false },
      { lender: "Me", lendee: "Sari", amount: 50_000, settled: false },
      { lender: "Sari", lendee: "Me", amount: -20_000, settled: false },
      { lender: "Me", lendee: "Andi", amount: 10_000, settled: true },
    ];
    expect(borrowBalances(rows, "Me")).toEqual([
      { person: "Budi", net: 0, settled: true },
      { person: "Sari", net: 30_000, settled: false },
    ]);
  });
});

describe("pair balances", () => {
  const pairs = pairBalances(accounts, txns);
  const sumBy = (side: 0 | 1) => {
    const out: Record<string, number> = {};
    for (const [key, value] of pairs) {
      const id = key.split("|")[side];
      out[id] = (out[id] ?? 0) + value;
    }
    return out;
  };

  it("adds up to each Fund's balance", () => {
    expect(sumBy(0)).toEqual(Object.fromEntries(balances));
  });

  it("adds up to each Budget's remaining", () => {
    const budgets = envelopeBalances(envelopes, txns, plan, accounts);
    const remaining = sumBy(1);
    for (const id of envelopes) expect(remaining[id] ?? 0).toBe(budgets.get(id)!.remaining);
  });

  it("moves money between Funds inside one Budget", () => {
    expect(pairs.get("jago|meal")).toBe(600_000 - 45_000 - 50_000);
    expect(pairs.get("cash|meal")).toBe(100_000 - 30_000 + 50_000);
  });
});

describe("daily spending", () => {
  it("sums expenses per cycle day and leaves out savings and opening rows", () => {
    const dated = txns.map((t, i) => ({ ...t, date: i < 10 ? "2026-09-25" : "2026-09-27" }));
    const days = dailySpending(dated, cycle);
    expect(days).toHaveLength(28);
    expect(days[0]).toEqual({ date: "2026-09-25", total: 45_000 + 30_000 });
    expect(days[1].total).toBe(0);
    // Fuel 23.450, coffee 35.000, uncategorised 15.000 and parking 1.501; the saving is left out.
    expect(days[2]).toEqual({ date: "2026-09-27", total: 23_450 + 35_000 + 15_000 + 1_501 });
    expect(days.at(-1)!.date).toBe("2026-10-22");
  });
});

describe("payback of one borrow item", () => {
  it("reverses a loan into its own Fund and Budget, capped at what is still owed", () => {
    expect(paybackOf({ item: "Lunch", amount: 250_000, fundId: "cash", envelopeId: "meal" }, "Sam", 200_000)).toEqual({
      person: "Sam",
      direction: "in",
      item: "Paid back: Lunch",
      amount: 200_000,
      sourceAccountId: "cash",
      envelopeId: "meal",
      splits: [{ envelopeId: "meal", amount: 200_000 }],
    });
  });

  it("pays borrowed money back out, and keeps a tally-only item tally-only", () => {
    expect(paybackOf({ item: "Rent", amount: -80_000, fundId: "cash", envelopeId: "rent" }, "Uma", 500_000)).toMatchObject({
      direction: "out",
      amount: 80_000,
      envelopeId: "rent",
    });
    expect(paybackOf({ item: "Snacks", amount: 40_000, fundId: null, envelopeId: "meal" }, "Pat", 40_000)).toEqual({
      person: "Pat",
      direction: "in",
      item: "Paid back: Snacks",
      amount: 40_000,
      sourceAccountId: null,
      envelopeId: null,
    });
  });
});

describe("owed per row", () => {
  it("pays off the oldest rows first and leaves the rest owed", () => {
    const rows = [
      { id: "rent", amount: 250_000, date: "2026-12-10" },
      { id: "ticket", amount: 300_000, date: "2026-12-03" },
      { id: "meal", amount: 130_000, date: "2026-12-18" },
      { id: "back", amount: -345_254, date: "2026-12-20" },
    ];
    expect(owedPerRow(rows)).toEqual(new Map([["rent", 204_746], ["meal", 130_000]]));
  });

  it("works the same way for money you borrowed, and is empty when even", () => {
    expect(owedPerRow([
      { id: "b1", amount: -80_000, date: "2026-12-01" },
      { id: "p1", amount: 30_000, date: "2026-12-05" },
    ])).toEqual(new Map([["b1", 50_000]]));
    expect(owedPerRow([{ id: "a", amount: 10, date: "2026-12-01" }, { id: "b", amount: -10, date: "2026-12-02" }]).size).toBe(0);
  });
});

describe("savings", () => {
  const savings = new Set(["investment"]);
  const keep = row({ type: "saving", sourceAccountId: "jago", sourceEnvelopeId: "unallocated", destAccountId: "jago", destEnvelopeId: "investment", amount: 200_000 });
  const moved = row({ type: "transfer", sourceAccountId: "jago", sourceEnvelopeId: "unallocated", destAccountId: "dana", destEnvelopeId: "investment", amount: 50_000 });
  const back = row({ type: "transfer", sourceAccountId: "jago", sourceEnvelopeId: "investment", destAccountId: "jago", destEnvelopeId: "meal", amount: 30_000 });
  const all = [...txns, keep, moved, back];

  it("moves a kept saving between Budgets, inside the Fund", () => {
    const envs = envelopeBalances(envelopes, all, [], accounts);
    expect(envs.get("investment")).toMatchObject({ allocated: 220_000, spent: 0, movedOut: 0, remaining: 220_000 });
    expect(envs.get("unallocated")!.allocated).toBe(500_000 + 3_789_316 - 1_100_000 - 250_000);
    expect(accountBalances(accounts, all).get("jago")).toBe(balances.get("jago")! - 50_000);
    expect([...envs.values()].reduce((s, e) => s + e.remaining, 0)).toBe(totalFunds(accountBalances(accounts, all)));
  });

  it("carries a kept saving in the pair balances Close cycle uses", () => {
    const pairs = pairBalances(accounts, all);
    expect(pairs.get("jago|investment")).toBe(200_000 - 30_000);
    expect(pairs.get("dana|investment")).toBe(50_000);
  });

  it("leaves savings in usable Funds out of Usable funds, not those elsewhere", () => {
    // Dana doesn't count as usable, so its 50,000 was never in Usable funds.
    expect(savingsHeld(accounts, pairBalances(accounts, all), savings)).toBe(170_000);
    expect(savingsHeld(accounts, new Map([["jago|investment", -5]]), savings)).toBe(0);
  });

  it("counts saving records and moves into savings as saved, moves out as withdrawn", () => {
    // The fixture's 500,000 saving to External counts too.
    expect(savingsFlow(all, savings)).toEqual({ saved: 500_000 + 200_000 + 50_000, withdrawn: 30_000 });
  });

  it("paces a goal by months to its date", () => {
    expect(goalPace(1_000_000, 400_000, null, "2026-12-27")).toEqual({ left: 600_000, progress: 0.4, months: null, perMonth: null, pastDue: false });
    expect(goalPace(1_000_000, 400_000, "2027-06-27", "2026-12-27")).toMatchObject({ months: 6, perMonth: 100_000 });
    expect(goalPace(1_000_000, 400_000, "2027-06-26", "2026-12-27")).toMatchObject({ months: 5, perMonth: 120_000 });
    expect(goalPace(1_000_000, 400_000, "2026-12-01", "2026-12-27")).toMatchObject({ months: 0, perMonth: 600_000, pastDue: true });
    expect(goalPace(1_000_000, 1_200_000, "2026-12-01", "2026-12-27")).toMatchObject({ left: 0, progress: 1, pastDue: false });
  });
});

describe("combine splits at close", () => {
  const sumBy = (m: Map<string, number>, side: 0 | 1) => {
    const out: Record<string, number> = {};
    for (const [k, v] of m) out[k.split("|")[side]] = (out[k.split("|")[side]] ?? 0) + v;
    return out;
  };
  const tidy = (m: Map<string, number>) => Object.fromEntries([...m].filter(([, v]) => v));

  it("pays a split Budget's negative pairs from its positive one, through Unallocated", () => {
    // The 27 Dec Wants carry-over: Jago +77.000, Cash −36.000, Mandiri −41.000.
    const pairs = new Map([["jago|wants", 77_000], ["cash|wants", -36_000], ["mandiri|wants", -41_000], ["jago|un", 4_000_000], ["cash|un", 300_000]]);
    const { pairs: out, combined } = combineSplits(pairs, "un");
    expect(combined).toEqual(["wants"]);
    expect(tidy(out)).toEqual({ "jago|un": 4_077_000, "cash|un": 264_000, "mandiri|un": -41_000 });
    expect(sumBy(out, 0)).toEqual(sumBy(pairs, 0));
    expect(sumBy(out, 1).wants).toBe(0);
  });

  it("keeps an overspend, and leaves single-Fund, all-negative and Unallocated pairs alone", () => {
    const pairs = new Map([
      ["jago|meal", 30_000], ["cash|meal", -50_000], ["mandiri|meal", -20_000],
      ["jago|fuel", 51_670],
      ["cash|gifts", -10_000], ["mandiri|gifts", -5_000],
      ["jago|un", 100], ["cash|un", -100],
    ]);
    const { pairs: out, combined } = combineSplits(pairs, "un");
    expect(combined).toEqual(["meal"]);
    // Meal's 30.000 pays the largest negative first; 40.000 of overspend stays visible.
    expect(tidy(out)).toMatchObject({ "cash|meal": -20_000, "mandiri|meal": -20_000, "jago|fuel": 51_670, "cash|gifts": -10_000, "mandiri|gifts": -5_000, "jago|un": 30_100, "cash|un": -30_100 });
    expect(out.get("jago|meal")).toBe(0);
    expect(sumBy(out, 0)).toEqual(sumBy(pairs, 0));
    expect(sumBy(out, 1)).toEqual(sumBy(pairs, 1));
  });
});
