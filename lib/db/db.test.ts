import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { scopedTo } from "../dal";
import { accountBalances, envelopeBalances, lineTotal, pairBalances, repaySplit, savingsHeld } from "../finance";
import type { Db } from "./index";
import { accounts, borrows, categories, cycles, envelopes, pushSubscriptions, settings, subcategories, transactions, wishlist } from "./schema";
import { sharedBorrows } from "../share";
import { localNow } from "../calendar";
import { sendDueReminders } from "../push";
import { changePassword, createUser, deleteUser, listUsers, renameUser, resetPassword } from "../users";
import { DEFAULT_SHORTCUTS, seedUser } from "./seed";

const addDaysIso = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

// Runs the real /drizzle migrations on PGlite, Postgres compiled to WASM, so no server is needed.
let db: Db;
let alice: string;
let bob: string;

async function addCycle(owner: string, startDate: string, endDate: string) {
  const [cycle] = await db.insert(cycles).values({ userId: owner, name: startDate, startDate, endDate }).returning();
  return cycle;
}

beforeAll(async () => {
  const pg = drizzle({ client: new PGlite({ extensions: { pg_trgm, btree_gist } }) });
  await migrate(pg, { migrationsFolder: "drizzle" });
  db = pg as unknown as Db;
  alice = (await seedUser(db, "alice", "hash")).userId;
  bob = (await seedUser(db, "bob", "hash")).userId;
}, 60_000);

describe("seed", () => {
  it("creates the SPEC accounts with their flags", async () => {
    const rows = await scopedTo(db, alice).accounts();
    expect(rows.map((a) => [a.name, a.kind, a.countsAsUsable, a.minBalance])).toEqual([
      ["Cash", "cash", true, 0],
      ["Mandiri", "bank", true, 37_000],
      ["Jago", "bank", true, 0],
      ["Dana", "e_wallet", false, 0],
      ["Gopay", "e_wallet", false, 0],
      ["Shopee Pay", "e_wallet", false, 0],
      ["e-Money", "e_wallet", false, 0],
      ["External", "external", false, 0],
    ]);
  });

  it("creates the envelopes with Unallocated as the only system one", async () => {
    const rows = await scopedTo(db, alice).envelopes();
    expect(rows).toHaveLength(14);
    expect(rows.filter((e) => e.isSystem).map((e) => e.name)).toEqual(["Unallocated"]);
  });

  it("creates the SPEC section 2b taxonomy", async () => {
    const dal = scopedTo(db, alice);
    const cats = await dal.categories();
    const subs = await dal.subcategories();
    expect(cats).toHaveLength(13);
    expect(subs).toHaveLength(54);
    expect(cats.filter((c) => c.kind === "income").map((c) => c.name)).toEqual(["Income"]);
    expect(cats.filter((c) => c.kind === "saving").map((c) => c.name)).toEqual(["Saving"]);

    const byName = Object.fromEntries(subs.map((s) => [s.name, s.defaultClassification]));
    expect(byName.Meal).toBe("needs");
    expect(byName.Coffee).toBe("wants");
    expect(byName["Zakat & Infaq"]).toBe("needs");
    expect(byName.Salary).toBeNull();
    expect(byName["Emergency Fund"]).toBeNull();
  });

  it("writes default settings", async () => {
    const row = await scopedTo(db, alice).settings();
    expect(row.defaultPayDay).toBe(25);
    expect(row.shortcuts).toEqual(DEFAULT_SHORTCUTS);
  });

  it("does nothing the second time, even after a rename", async () => {
    await db.update(envelopes).set({ name: "Makan" }).where(eq(envelopes.name, "Meal"));
    const again = await seedUser(db, "alice", "other-hash");
    expect(again).toEqual({ userId: alice, seeded: false });
    const names = (await scopedTo(db, alice).envelopes()).map((e) => e.name);
    expect(names).toContain("Makan");
    expect(names).not.toContain("Meal");
    await db.update(envelopes).set({ name: "Meal" }).where(eq(envelopes.name, "Makan"));
  });
});

describe("schema", () => {
  it("has both extensions and the trigram index", async () => {
    const ext = await db.execute(sql`select extname from pg_extension where extname in ('pg_trgm', 'btree_gist')`);
    expect(ext.rows).toHaveLength(2);
    const idx = await db.execute(
      sql`select indexdef from pg_indexes where indexname = 'transactions_item_trgm_idx'`,
    );
    expect(String(ext.rows.length && idx.rows[0]?.indexdef)).toContain("gin_trgm_ops");
  });

  it("rejects overlapping cycles for one user but not across users", async () => {
    await addCycle(alice, "2026-01-25", "2026-02-24");
    await expect(addCycle(alice, "2026-02-24", "2026-03-24")).rejects.toThrow();
    await expect(addCycle(bob, "2026-02-01", "2026-02-24")).resolves.toBeTruthy();
    await expect(addCycle(alice, "2026-02-25", "2026-03-24")).resolves.toBeTruthy();
  });

  it("lets neighbouring cycles move together inside one transaction", async () => {
    const first = await addCycle(alice, "2027-01-25", "2027-02-24");
    const second = await addCycle(alice, "2027-02-25", "2027-03-24");
    await db.transaction(async (tx) => {
      await tx.update(cycles).set({ startDate: "2027-02-20" }).where(eq(cycles.id, second.id));
      await tx.update(cycles).set({ endDate: "2027-02-19" }).where(eq(cycles.id, first.id));
    });
  });

  it("computes totals as whole rupiah", async () => {
    const cycle = await addCycle(alice, "2028-01-25", "2028-02-24");
    const [source] = await db.select().from(accounts).where(eq(accounts.name, "Cash")).limit(1);
    const [row] = await db
      .insert(transactions)
      .values({
        cycleId: cycle.id,
        date: "2028-01-26",
        item: "Pertalite",
        sourceAccountId: source.id,
        destAccountId: source.id,
        type: "expense",
        amount: 10_000,
        quantity: "2.255",
        discount: 500,
      })
      .returning();
    expect(row.total).toBe(22_050);
    expect(row.tags).toEqual([]);
    expect(row.isOpening).toBe(false);

    const [wish] = await db
      .insert(wishlist)
      .values({ userId: alice, item: "Helmet", price: 500_000, quantity: "2", discount: 50_000 })
      .returning();
    expect(wish.total).toBe(950_000);
  });

  it("rounds totals the same way as lineTotal in lib/finance", async () => {
    const cycle = await addCycle(alice, "2031-01-25", "2031-02-24");
    const [cash] = await db.select().from(accounts).where(eq(accounts.name, "Cash")).limit(1);
    const lines = [
      { quantity: "0.5", amount: 3_001, discount: 0 },
      { quantity: "0.5", amount: 1, discount: 1 },
      { quantity: "1.001", amount: 999, discount: 0 },
      { quantity: "22.5", amount: 13_333, discount: 7 },
      { quantity: "0.333", amount: 1_500, discount: 0 },
    ];
    const rows = await db
      .insert(transactions)
      .values(
        lines.map((l) => ({
          ...l,
          cycleId: cycle.id,
          date: "2031-01-26",
          item: "Rounding",
          sourceAccountId: cash.id,
          destAccountId: cash.id,
          type: "expense" as const,
        })),
      )
      .returning();
    expect(rows.map((r) => r.total)).toEqual(lines.map(lineTotal));
  });

  it("rejects a pay day outside 1 to 31", async () => {
    await expect(db.update(settings).set({ defaultPayDay: 32 }).where(eq(settings.userId, alice))).rejects.toThrow();
  });
});

describe("scopedTo", () => {
  it("hides one user's rows from another, including through a parent id", async () => {
    const cycle = await addCycle(alice, "2029-01-25", "2029-02-24");
    const [mine] = await scopedTo(db, alice).accounts();
    await db.insert(transactions).values({
      cycleId: cycle.id,
      date: "2029-01-26",
      item: "Only for Alice",
      sourceAccountId: mine.id,
      destAccountId: mine.id,
      type: "expense",
      amount: 1,
    });

    const asAlice = scopedTo(db, alice);
    const asBob = scopedTo(db, bob);
    expect(await asAlice.transactions(cycle.id)).toHaveLength(1);
    expect(await asBob.transactions(cycle.id)).toHaveLength(0);
    expect(await asBob.planItems(cycle.id)).toHaveLength(0);
    expect(await asBob.reconciliations(cycle.id)).toHaveLength(0);

    const ids = async (user: string) => ({
      accounts: (await scopedTo(db, user).accounts()).map((a) => a.id),
      categories: (await scopedTo(db, user).categories()).map((c) => c.id),
      subcategories: (await scopedTo(db, user).subcategories()).map((s) => s.id),
      cycles: (await scopedTo(db, user).cycles()).map((c) => c.id),
    });
    const [a, b] = [await ids(alice), await ids(bob)];
    for (const key of ["accounts", "categories", "subcategories", "cycles"] as const) {
      expect(a[key].filter((id) => b[key].includes(id))).toEqual([]);
    }
    expect((await asBob.cycles()).map((c) => c.id)).not.toContain(cycle.id);

    const bobCategories = await db.select().from(categories).where(eq(categories.userId, bob));
    const bobSubs = await asBob.subcategories();
    expect(bobSubs.every((s) => bobCategories.some((c) => c.id === s.categoryId))).toBe(true);
    expect(await db.select().from(subcategories)).toHaveLength(108);
  });
});

describe("Quick Record write path", () => {
  const ids = async (user: string) => {
    const dal = scopedTo(db, user);
    const accts = await dal.accounts();
    return {
      dal,
      cash: accts.find((a) => a.name === "Cash")!.id,
      external: accts.find((a) => a.kind === "external")!.id,
      unallocated: (await dal.envelopes()).find((e) => e.isSystem)!.id,
    };
  };
  const entry = (a: { cash: string; external: string }, over: object = {}) => ({
    id: crypto.randomUUID(),
    item: "Kopi susu",
    type: "expense",
    sourceAccountId: a.cash,
    destAccountId: a.external,
    amount: 18_000,
    date: "2032-03-01",
    ...over,
  });

  it("asks for a cycle, then starts one that ends the day before the next pay day", async () => {
    const a = await ids(alice);
    expect(await a.dal.addTransaction(entry(a))).toEqual({ ok: false, needsCycle: true });
    expect(await a.dal.startCycle("2032-03-02", "2032-03-01", 25)).toMatch(/on or before/);
    expect(await a.dal.startCycle("2032-02-25", "2032-03-01", 25)).toBeNull();
    const cycle = await a.dal.cycleOn("2032-03-01");
    expect([cycle?.startDate, cycle?.endDate, cycle?.name]).toEqual(["2032-02-25", "2032-03-24", "25 Feb – 24 Mar 2032"]);
  });

  it("closes the gap to the cycle before when the next one starts", async () => {
    const a = await ids(alice);
    expect(await a.dal.startCycle("2032-04-23", "2032-04-24", 25)).toBeNull();
    expect((await a.dal.cycleOn("2032-03-30"))?.endDate).toBe("2032-04-22");
    expect((await a.dal.cycleOn("2032-04-24"))?.endDate).toBe("2032-05-24");
  });

  it("saves once per id and stores Unallocated for an empty Budget", async () => {
    const a = await ids(alice);
    const input = entry(a);
    expect(await a.dal.addTransaction(input)).toEqual({ ok: true });
    expect(await a.dal.addTransaction(input)).toEqual({ ok: true });
    const rows = (await db.select().from(transactions).where(eq(transactions.id, input.id)));
    expect(rows).toHaveLength(1);
    expect([rows[0].sourceEnvelopeId, rows[0].destEnvelopeId]).toEqual([a.unallocated, a.unallocated]);
  });

  it("saves a batch all or nothing", async () => {
    const a = await ids(alice);
    const b = await ids(bob);
    const good = [entry(a, { item: "Batch one" }), entry(a, { item: "Batch two" })];
    const count = async () =>
      (await db.select().from(transactions)).filter((t) => t.item.startsWith("Batch")).length;

    const bad = await a.dal.addTransactions([...good, entry(a, { item: "Batch three", sourceAccountId: b.cash })]);
    expect(bad.ok === false && bad.index).toBe(2);
    expect(await count()).toBe(0);

    expect(await a.dal.addTransactions(good)).toEqual({ ok: true });
    expect(await count()).toBe(2);
    expect(await a.dal.addTransactions([])).toMatchObject({ ok: false, tooMany: true });
  });

  it("refuses another user's Fund and won't let them edit or undo the record", async () => {
    const a = await ids(alice);
    const b = await ids(bob);
    const theirs = await a.dal.addTransaction(entry(a, { sourceAccountId: b.cash }));
    expect(theirs.ok).toBe(false);
    expect("error" in theirs && theirs.error?.issues.map((i) => i.path[0])).toContain("sourceAccountId");

    const input = entry(a, { item: "Mine" });
    await a.dal.addTransaction(input);
    expect(await b.dal.updateTransaction({ ...entry(b), id: input.id })).toEqual({ ok: false, missing: true });
    await b.dal.deleteTransaction(input.id);
    expect(await db.select().from(transactions).where(eq(transactions.id, input.id))).toHaveLength(1);
    await a.dal.deleteTransaction(input.id);
    expect(await db.select().from(transactions).where(eq(transactions.id, input.id))).toHaveLength(0);
  });

  it("suggests past items fuzzily, ranked by use, each with its latest row", async () => {
    const a = await ids(alice);
    await a.dal.addTransaction(entry(a, { item: "Kopi susu", amount: 20_000, date: "2032-03-05" }));
    await a.dal.addTransaction(entry(a, { item: "Kopi hitam", date: "2032-03-02" }));
    const { history } = await a.dal.suggestItems("kopi", "2032-03-06", undefined);
    expect(history.map((h) => h.item)).toEqual(["Kopi susu", "Kopi hitam"]);
    expect(history[0].amount).toBe(20_000);
    expect((await a.dal.suggestItems("kopi susuu", "2032-03-06", undefined)).history[0]?.item).toBe("Kopi susu");
    expect((await scopedTo(db, bob).suggestItems("kopi", "2032-03-06", undefined)).history).toEqual([]);
  });

  it("refuses a cycle start that would orphan records of the cycle before", async () => {
    const a = await ids(alice);
    expect(await a.dal.startCycle("2032-03-04", "2032-03-30", 25)).toMatch(/already starts|records on or after/);
  });
});

describe("M4 cycles, plan and search", () => {
  let carol: string;
  let dal: ReturnType<typeof scopedTo>;
  let ids: { cash: string; jago: string; external: string; unallocated: string; meal: string; mealSub: string };
  const record = (over: object) => ({
    id: crypto.randomUUID(),
    item: "Nasi padang",
    type: "expense",
    sourceAccountId: ids.cash,
    destAccountId: ids.external,
    amount: 25_000,
    date: "2033-01-26",
    ...over,
  });

  beforeAll(async () => {
    carol = (await seedUser(db, "carol", "hash")).userId;
    dal = scopedTo(db, carol);
    const accts = await dal.accounts();
    const envs = await dal.envelopes();
    const subs = await dal.subcategories();
    ids = {
      cash: accts.find((a) => a.name === "Cash")!.id,
      jago: accts.find((a) => a.name === "Jago")!.id,
      external: accts.find((a) => a.kind === "external")!.id,
      unallocated: envs.find((e) => e.isSystem)!.id,
      meal: envs.find((e) => e.name === "Meal")!.id,
      mealSub: subs.find((s) => s.name === "Meal")!.id,
    };
    expect(await dal.startCycle("2033-01-25", "2033-01-25", 25)).toBeNull();
    const salary = { type: "income", sourceAccountId: ids.external, destAccountId: ids.jago, amount: 5_000_000, item: "Salary", date: "2033-01-25" };
    expect((await dal.addTransaction(record(salary))).ok).toBe(true);
    const allocate = { type: "transfer", sourceAccountId: ids.jago, destAccountId: ids.jago, sourceEnvelopeId: ids.unallocated, destEnvelopeId: ids.meal, amount: 600_000, item: "Allocate to Meal" };
    expect((await dal.addTransaction(record(allocate))).ok).toBe(true);
    // Meal money moved to Cash, then spent from Cash: Cash|Meal ends negative.
    const move = { type: "transfer", sourceAccountId: ids.jago, destAccountId: ids.cash, sourceEnvelopeId: ids.meal, destEnvelopeId: ids.meal, amount: 50_000, item: "Tarik tunai" };
    expect((await dal.addTransaction(record(move))).ok).toBe(true);
    expect((await dal.addTransaction(record({ sourceEnvelopeId: ids.meal, subcategoryId: ids.mealSub, amount: 75_000, tags: ["work trip"] }))).ok).toBe(true);
  });

  const cycleOf = async (date: string) => (await dal.cycleOn(date))!;

  it("saves, edits and copies plan items, checking pairings like a record", async () => {
    const cycle = await cycleOf("2033-01-26");
    const item = { id: crypto.randomUUID(), item: "Rent", type: "expense", sourceAccountId: ids.jago, destAccountId: ids.external, amount: 1_500_000, frequency: "monthly", date: "2033-02-01" };
    expect(await dal.savePlanItem(cycle.id, item, "add")).toEqual({ ok: true });
    expect((await dal.savePlanItem(cycle.id, { ...item, id: crypto.randomUUID(), destAccountId: ids.cash }, "add")).ok).toBe(false);
    expect(await dal.savePlanItem(cycle.id, { ...item, amount: 1_600_000, date: null }, "edit")).toEqual({ ok: true });
    const [saved] = await dal.planItems(cycle.id);
    expect([saved.amount, saved.date, saved.frequency, saved.sourceEnvelopeId]).toEqual([1_600_000, null, "monthly", ids.unallocated]);
    expect((await scopedTo(db, bob).savePlanItem(cycle.id, item, "edit")).ok).toBe(false);
    expect(await scopedTo(db, bob).deletePlanItem(saved.id)).toBeNull();
    await dal.savePlanItem(cycle.id, { ...item, id: crypto.randomUUID(), item: "Internet", amount: 300_000, date: "2033-02-03" }, "add");
  });

  it("filters transactions and keeps them to their owner", async () => {
    const all = { cycle: "all" } as const;
    expect((await dal.searchTransactions({ ...all, q: "padang" }, 50)).map((t) => t.item)).toEqual(["Nasi padang"]);
    expect(await dal.searchTransactions({ ...all, type: "transfer" }, 50)).toHaveLength(2);
    expect(await dal.searchTransactions({ ...all, tag: "work trip" }, 50)).toHaveLength(1);
    expect(await dal.searchTransactions({ ...all, fund: ids.cash }, 50)).toHaveLength(2);
    const food = (await dal.subcategories()).find((s) => s.id === ids.mealSub)!.categoryId;
    expect(await dal.searchTransactions({ ...all, category: food }, 50)).toHaveLength(1);
    expect(await dal.searchTransactions({ ...all, class: "none" }, 50)).toHaveLength(3);
    expect(await dal.tags()).toEqual(["work trip"]);
    expect(await scopedTo(db, bob).searchTransactions({ ...all, q: "padang" }, 50)).toEqual([]);
  });

  it("pages transactions and totals every match in SQL", async () => {
    const all = { cycle: "all" } as const;
    const every = await dal.searchTransactions(all, 1000);
    const pages = [...(await dal.searchTransactions(all, 2)), ...(await dal.searchTransactions(all, 2, 2))];
    expect(pages.map((t) => t.id)).toEqual(every.slice(0, 4).map((t) => t.id));
    const real = every.filter((t) => !t.isOpening);
    const sum = (types: string[]) => real.filter((t) => types.includes(t.type)).reduce((s, t) => s + lineTotal(t), 0);
    expect(await dal.summarizeTransactions(all)).toEqual({ count: every.length, spent: sum(["expense", "saving"]), income: sum(["income"]) });
    expect((await scopedTo(db, bob).summarizeTransactions(all)).count).toBe(0);
  });

  it("moves a pay day without gaps, and refuses one that strands records", async () => {
    expect(await dal.startCycle("2033-02-25", "2033-02-25", 25)).toBeNull();
    const second = await cycleOf("2033-02-25");
    expect(await dal.moveCycleStart(second.id, "2033-01-25")).toMatch(/on or before the start/);
    expect(await dal.moveCycleStart(second.id, "2033-01-26")).toMatch(/has records on or after/);
    expect(await dal.moveCycleStart(second.id, "2033-02-23")).toBeNull();
    expect((await cycleOf("2033-02-22")).endDate).toBe("2033-02-22");
    expect((await cycleOf("2033-02-23")).name).toBe("23 Feb – 24 Mar 2033");
    expect(await scopedTo(db, bob).moveCycleStart(second.id, "2033-02-20")).toMatch(/doesn't exist/);
  });

  it("closes a cycle: locks it, carries each Fund and Budget pair over with split Budgets combined, copies the plan", async () => {
    const first = await cycleOf("2033-01-26");
    const second = await cycleOf("2033-02-23");
    expect(await dal.closeCycle(second.id, "2033-03-25", 25)).toMatchObject({ error: expect.stringMatching(/first/) });
    expect(await dal.closeCycle(first.id, "ignored", 25)).toMatchObject({ error: null });
    expect((await cycleOf("2033-01-26")).status).toBe("closed");

    const opening = (await dal.transactions(second.id)).filter((t) => t.isOpening);
    const pairs = Object.fromEntries(opening.map((t) => [`${t.destAccountId}|${t.destEnvelopeId}`, t.amount]));
    // Meal was spent from Cash while its money sat in Jago: Jago pays Cash's −25.000 back, through
    // each Fund's Unallocated. Meal still totals 525.000, Jago 4.950.000 and Cash −25.000.
    expect(pairs).toEqual({
      [`${ids.jago}|${ids.unallocated}`]: 4_425_000,
      [`${ids.jago}|${ids.meal}`]: 525_000,
      [`${ids.cash}|${ids.unallocated}`]: -25_000,
    });
    expect(opening.every((t) => t.type === "income" && t.sourceAccountId === ids.external && t.date === "2033-02-23")).toBe(true);

    // The plan came along, with dates moved by the 29 days between the starts.
    const plan = await dal.planItems(second.id);
    expect(plan.map((p) => [p.item, p.date])).toEqual([["Rent", null], ["Internet", "2033-03-04"]]);
  });

  it("refuses every write to a closed cycle", async () => {
    const first = await cycleOf("2033-01-26");
    const [row] = (await dal.transactions(first.id)).filter((t) => t.item === "Nasi padang");
    expect(await dal.addTransaction(record({}))).toEqual({ ok: false, closed: true });
    expect(await dal.updateTransaction(record({ id: row.id, date: "2033-02-24" }))).toEqual({ ok: false, closed: true });
    expect(await dal.deleteTransaction(row.id)).toBe(false);
    const [planned] = await dal.planItems(first.id);
    expect(await dal.deletePlanItem(planned.id)).toBeNull();
    expect(await dal.savePlanItem(first.id, { ...planned, id: crypto.randomUUID() }, "add")).toEqual({ ok: false, closed: true });
    expect(await dal.copyPreviousPlan(first.id)).toMatch(/closed/);
    expect(await dal.moveCycleStart(first.id, "2033-01-24")).toMatch(/closed/);
    expect(await dal.closeCycle(first.id, "2033-02-23", 25)).toMatchObject({ error: expect.stringMatching(/already closed/) });
  });

  it("moves opening rows with the pay day, and creates the next cycle on close", async () => {
    const second = await cycleOf("2033-02-23");
    expect(await dal.moveCycleStart(second.id, "2033-02-24")).toBeNull();
    expect((await dal.transactions(second.id)).filter((t) => t.isOpening).every((t) => t.date === "2033-02-24")).toBe(true);
    expect((await cycleOf("2033-02-23")).status).toBe("closed");

    expect(await dal.closeCycle(second.id, "2033-03-24", 25)).toMatchObject({ error: null });
    const third = await cycleOf("2033-03-24");
    expect([third.startDate, third.endDate, third.status]).toEqual(["2033-03-24", "2033-04-24", "open"]);
    expect((await cycleOf("2033-03-23")).endDate).toBe("2033-03-23");
    expect((await dal.transactions(third.id)).filter((t) => t.isOpening)).toHaveLength(3);
  });
});

describe("M5 supporting screens", () => {
  let dave: string;
  let dal: ReturnType<typeof scopedTo>;
  let cash: string;

  beforeAll(async () => {
    dave = (await seedUser(db, "dave", "hash")).userId;
    dal = scopedTo(db, dave);
    cash = (await dal.accounts()).find((a) => a.name === "Cash")!.id;
    expect(await dal.startCycle("2034-01-25", "2034-01-25", 25)).toBeNull();
  });

  it("saves counts newest first and refuses other users' Funds and closed cycles", async () => {
    const [cycle] = await dal.cycles();
    expect(await dal.addCount(cycle.id, { accountId: cash, counted: 100_000 })).toBeNull();
    expect(await dal.addCount(cycle.id, { accountId: cash, counted: 120_000, note: "after lunch" })).toBeNull();
    expect((await dal.reconciliations(cycle.id)).map((c) => c.countedBalance)).toEqual([120_000, 100_000]);
    const bobCash = (await scopedTo(db, bob).accounts()).find((a) => a.name === "Cash")!.id;
    expect(await dal.addCount(cycle.id, { accountId: bobCash, counted: 1 })).toMatch(/your Funds/);
    expect(await scopedTo(db, bob).addCount(cycle.id, { accountId: bobCash, counted: 1 })).toMatch(/doesn't exist/);
    await db.update(cycles).set({ status: "closed" }).where(eq(cycles.id, cycle.id));
    expect(await dal.addCount(cycle.id, { accountId: cash, counted: 1 })).toMatch(/closed/);
    expect(await dal.deleteCount((await dal.reconciliations(cycle.id))[0].id)).toBe(false);
    await db.update(cycles).set({ status: "open" }).where(eq(cycles.id, cycle.id));
  });

  it("signs borrows and settles a person only at zero", async () => {
    const row = { person: "Rina", item: "Dinner", amount: 50_000, date: "2034-01-26" };
    expect(await dal.addBorrow({ ...row, direction: "out" })).toBeNull();
    expect(await dal.settleBorrows("Rina")).toMatch(/isn't zero/);
    expect(await dal.addBorrow({ ...row, item: "Paid back", direction: "in" })).toBeNull();
    expect((await dal.borrows()).map((b) => [b.lender, b.lendee, b.amount])).toEqual(
      expect.arrayContaining([["Me", "Rina", 50_000], ["Rina", "Me", -50_000]]),
    );
    expect(await scopedTo(db, bob).settleBorrows("Rina")).toMatch(/Nothing open/);
    expect(await dal.settleBorrows("Rina")).toBeNull();
    expect((await dal.borrows()).every((b) => b.settled)).toBe(true);
    expect(await dal.addBorrow({ ...row, person: "me", direction: "out" })).toMatch(/other person/);
  });

  it("moves borrow money, pays it back to the Budgets it left, and keeps it out of spending", async () => {
    const [cycle] = await dal.cycles();
    const accts = await dal.accounts();
    const envs = await dal.envelopes();
    const ids = envs.map((e) => e.id);
    const meal = envs.find((e) => e.name === "Meal")!.id;
    const unallocated = envs.find((e) => e.isSystem)!.id;
    const state = async () => {
      const txns = await dal.transactions(cycle.id);
      return { cash: accountBalances(accts, txns).get(cash), budgets: envelopeBalances(ids, txns, [], accts) };
    };
    const before = await state();
    const spent = async () => (await dal.summarizeTransactions({ cycle: cycle.id })).spent;
    const spentBefore = await spent();
    const lend = { person: "Sam", direction: "out", sourceAccountId: cash, date: "2034-01-27" };
    expect(await dal.addBorrow({ ...lend, item: "Ticket", amount: 300_000 })).toBeNull();
    expect(await dal.addBorrow({ ...lend, item: "Lunch", amount: 250_000, envelopeId: meal, date: "2034-01-28" })).toBeNull();
    const lent = await state();
    expect(lent.cash).toBe(before.cash! - 550_000);
    expect(lent.budgets.get(meal)).toMatchObject({ spent: before.budgets.get(meal)!.spent, movedOut: 250_000 });

    const sam = (await dal.borrows()).filter((b) => b.lendee === "Sam");
    const splits = repaySplit(sam, 500_000);
    expect(splits).toEqual([{ envelopeId: unallocated, amount: 300_000 }, { envelopeId: meal, amount: 200_000 }]);
    const repay = { ...lend, direction: "in", item: "Paid back", date: "2034-01-29" };
    expect(await dal.addBorrow({ ...repay, amount: 500_000, splits: [{ envelopeId: meal, amount: 1 }] })).toMatch(/add up/);
    expect(await dal.addBorrow({ ...repay, amount: 500_000, splits })).toBeNull();
    expect(await dal.addBorrow({ ...repay, amount: 50_000, splits: repaySplit((await dal.borrows()).filter((b) => [b.lender, b.lendee].includes("Sam")), 50_000) })).toBeNull();
    const after = await state();
    expect(after.cash).toBe(before.cash);
    for (const id of [meal, unallocated]) expect(after.budgets.get(id)!.remaining).toBe(before.budgets.get(id)!.remaining);
    expect(await spent()).toBe(spentBefore);

    // Loan money isn't offered as a Record suggestion, so it can't be repeated as a normal expense.
    expect((await dal.suggestItems("Ticket", "2034-01-30", cycle.id)).history).toEqual([]);
    const loan = (await dal.transactions(cycle.id)).find((t) => t.borrowId && t.item === "Lunch")!;
    expect(await dal.deleteTransaction(loan.id)).toBe(false);
    expect(await dal.deleteBorrow(loan.borrowId!)).toBe(true);
    expect((await dal.transactions(cycle.id)).some((t) => t.id === loan.id)).toBe(false);
    expect(await dal.addBorrow({ ...lend, item: "Late", amount: 1, date: "2040-01-01" })).toMatch(/No cycle/);
  });

  it("edits a borrow by rebuilding its money, keeping person and direction", async () => {
    const [cycle] = await dal.cycles();
    const accts = await dal.accounts();
    const envs = await dal.envelopes();
    const meal = envs.find((e) => e.name === "Meal")!.id;
    const fuel = envs.find((e) => e.name === "Fuel")!.id;
    const mandiri = accts.find((a) => a.name === "Mandiri")!.id;
    const state = async () => {
      const txns = await dal.transactions(cycle.id);
      const funds = accountBalances(accts, txns);
      const budgets = envelopeBalances([meal, fuel], txns, [], accts);
      return { cash: funds.get(cash), mandiri: funds.get(mandiri), meal: budgets.get(meal)!.remaining, fuel: budgets.get(fuel)!.remaining };
    };
    const before = await state();
    const lend = { person: "Vera", direction: "out", item: "Concert", amount: 100_000, date: "2034-01-27", sourceAccountId: cash, envelopeId: meal };
    expect(await dal.addBorrow(lend)).toBeNull();
    const vera = (await dal.borrows()).find((b) => b.item === "Concert")!;

    expect(await dal.updateBorrow(vera.id, { ...lend, item: "Concert tickets", amount: 70_000, date: "2034-01-28", sourceAccountId: mandiri, envelopeId: fuel })).toBeNull();
    const after = await state();
    expect(after).toEqual({ cash: before.cash, mandiri: before.mandiri! - 70_000, meal: before.meal, fuel: before.fuel - 70_000 });
    const linked = (await dal.transactions(cycle.id)).filter((t) => t.borrowId === vera.id);
    expect(linked.map((t) => [t.item, t.amount, t.date])).toEqual([["Concert tickets", 70_000, "2034-01-28"]]);
    expect((await dal.borrows()).find((b) => b.id === vera.id)).toMatchObject({ amount: 70_000, envelopeId: fuel, sourceAccountId: mandiri });

    expect(await dal.updateBorrow(vera.id, { ...lend, person: "Wendy" })).toMatch(/delete it/);
    expect(await dal.updateBorrow(vera.id, { ...lend, direction: "in" })).toMatch(/delete it/);
    expect(await dal.updateBorrow(vera.id, { ...lend, date: "2040-01-01" })).toMatch(/No cycle/);
    expect(await scopedTo(db, bob).updateBorrow(vera.id, lend)).toMatch(/doesn't exist/);
    // A borrow whose money was set up by hand (another Fund or amount) refuses a rebuild.
    const [record] = (await dal.transactions(cycle.id)).filter((t) => t.borrowId === vera.id);
    await db.update(transactions).set({ amount: 50_000 }).where(eq(transactions.id, record.id));
    expect(await dal.updateBorrow(vera.id, { ...lend, amount: 70_000, sourceAccountId: mandiri, envelopeId: fuel })).toMatch(/doesn't match/);
    await db.update(transactions).set({ amount: 70_000 }).where(eq(transactions.id, record.id));
    // Turning it tally-only removes its money.
    expect(await dal.updateBorrow(vera.id, { ...lend, sourceAccountId: null, envelopeId: null })).toBeNull();
    expect((await dal.transactions(cycle.id)).some((t) => t.borrowId === vera.id)).toBe(false);
    expect(await state()).toEqual(before);
    await dal.deleteBorrow(vera.id);
  });

  it("pays back borrowed money out of the item's own Budget, and keeps closed-cycle borrows", async () => {
    const [cycle] = await dal.cycles();
    const accts = await dal.accounts();
    const envs = await dal.envelopes();
    const meal = envs.find((e) => e.name === "Meal")!.id;
    const state = async () => {
      const txns = await dal.transactions(cycle.id);
      return { cash: accountBalances(accts, txns).get(cash), meal: envelopeBalances([meal], txns, [], accts).get(meal)! };
    };
    const before = await state();
    // Borrowed into Meal, then the item menu's Paid back: Money out from the same Fund and Budget.
    const borrowed = { person: "Uma", sourceAccountId: cash, envelopeId: meal, amount: 80_000, date: "2034-01-27" };
    expect(await dal.addBorrow({ ...borrowed, direction: "in", item: "Groceries" })).toBeNull();
    expect((await state()).meal.remaining).toBe(before.meal.remaining + 80_000);
    expect(await dal.addBorrow({ ...borrowed, direction: "out", item: "Paid back: Groceries", date: "2034-01-30" })).toBeNull();
    const after = await state();
    expect([after.cash, after.meal.remaining, after.meal.spent]).toEqual([before.cash, before.meal.remaining, before.meal.spent]);
    expect((await dal.borrows()).filter((b) => [b.lender, b.lendee].includes("Uma")).reduce((s, b) => s + b.amount, 0)).toBe(0);

    // Once the cycle holding its money is closed, the borrow can't be deleted.
    const uma = (await dal.borrows()).find((b) => b.item === "Groceries")!;
    await db.update(cycles).set({ status: "closed" }).where(eq(cycles.id, cycle.id));
    expect(await dal.deleteBorrow(uma.id)).toBe(false);
    expect(await dal.updateBorrow(uma.id, { person: "Uma", direction: "in", item: "Groceries", amount: 1, date: "2034-01-27" })).toMatch(/closed cycle/);
    expect((await dal.borrows()).some((b) => b.id === uma.id)).toBe(true);
    await db.update(cycles).set({ status: "open" }).where(eq(cycles.id, cycle.id));
    // A tally-only borrow has no money records, so it still deletes.
    expect(await dal.addBorrow({ person: "Uma", direction: "out", item: "Note only", amount: 5_000, date: "2020-01-01" })).toBeNull();
    expect(await dal.deleteBorrow((await dal.borrows()).find((b) => b.item === "Note only")!.id)).toBe(true);
  });

  it("adds, edits and toggles wishes for their owner only", async () => {
    const id = crypto.randomUUID();
    const wish = { id, item: "Keyboard", price: 1_250_000, priority: 1 };
    expect(await dal.saveWish(wish)).toBeNull();
    expect(await dal.saveWish({ ...wish, price: 1_100_000, discount: 100_000 })).toBeNull();
    expect((await dal.wishlist())[0]).toMatchObject({ price: 1_100_000, total: 1_000_000 });
    expect(await scopedTo(db, bob).saveWish({ ...wish, item: "Taken" })).toBeNull();
    expect((await dal.wishlist())[0].item).toBe("Keyboard");
    expect(await scopedTo(db, bob).setAcquired(id, true)).toBe(false);
    expect(await dal.setAcquired(id, true)).toBe(true);
    expect(await dal.saveWish({ ...wish, id: crypto.randomUUID(), discount: 2_000_000 })).toMatch(/discount/);
  });

  it("keeps a saving in its Fund, in a savings Budget, and carries it into the next cycle", async () => {
    const erin = scopedTo(db, (await seedUser(db, "saver", "hash")).userId);
    expect(await erin.startCycle("2035-01-25", "2035-01-25", 25)).toBeNull();
    const accts = await erin.accounts();
    const [jago, external] = [accts.find((a) => a.name === "Jago")!.id, accts.find((a) => a.kind === "external")!.id];
    expect(await erin.saveEnvelope(null, { name: "Tuition" })).toBeNull();
    const envs = await erin.envelopes();
    const [tuition, meal] = [envs.find((e) => e.name === "Tuition")!.id, envs.find((e) => e.name === "Meal")!.id];
    expect(await erin.saveEnvelope(tuition, { goal: 0 })).toMatch(/./);
    expect(await erin.saveEnvelope(tuition, { isSavings: true, goal: 5_000_000, goalDate: "2035-07-25" })).toBeNull();
    expect((await erin.envelopes()).find((e) => e.id === tuition)).toMatchObject({ isSavings: true, goal: 5_000_000, goalDate: "2035-07-25" });

    const base = { item: "Pay", type: "income", sourceAccountId: external, destAccountId: jago, amount: 1_000_000, date: "2035-01-25" };
    expect(await erin.addTransaction({ ...base, id: crypto.randomUUID() })).toEqual({ ok: true });
    const save = { ...base, item: "Tuition", type: "saving", sourceAccountId: jago, amount: 300_000 };
    expect(await erin.addTransaction({ ...save, id: crypto.randomUUID(), destEnvelopeId: meal })).toMatchObject({ ok: false });
    expect(await erin.addTransaction({ ...save, id: crypto.randomUUID(), destEnvelopeId: tuition })).toEqual({ ok: true });

    const [cycle] = await erin.cycles();
    const txns = await erin.transactions(cycle.id);
    expect(accountBalances(accts, txns).get(jago)).toBe(1_000_000);
    expect(envelopeBalances([tuition], txns, [], accts).get(tuition)).toMatchObject({ allocated: 300_000, spent: 0, remaining: 300_000 });
    expect(savingsHeld(accts, pairBalances(accts, txns), new Set([tuition]))).toBe(300_000);

    expect(await erin.closeCycle(cycle.id, "2035-02-25", 25)).toMatchObject({ error: null });
    const [next] = await erin.cycles();
    const opening = (await erin.transactions(next.id)).filter((t) => t.isOpening);
    expect(opening.find((t) => t.destEnvelopeId === tuition)).toMatchObject({ destAccountId: jago, amount: 300_000 });
  });

  it("combines a split Budget from the Fund the user picks, keeping every total", async () => {
    const me = scopedTo(db, (await seedUser(db, "combiner", "hash")).userId);
    const date = (await import("../calendar")).today();
    expect(await me.startCycle(date, date, Number(date.slice(8)))).toBeNull();
    const accts = await me.accounts();
    const [jago, cash, mandiri, external] = ["Jago", "Cash", "Mandiri"].map((n) => accts.find((a) => a.name === n)!.id).concat(accts.find((a) => a.kind === "external")!.id);
    const envs = await me.envelopes();
    const [meal, unallocated] = [envs.find((e) => e.name === "Meal")!.id, envs.find((e) => e.isSystem)!.id];
    const rec = (over: object) => me.addTransaction({ id: crypto.randomUUID(), item: "x", date, amount: 1, ...over });
    for (const [fund, amount] of [[jago, 500_000], [cash, 100_000], [mandiri, 100_000]] as const)
      expect(await rec({ type: "income", sourceAccountId: external, destAccountId: fund, amount })).toEqual({ ok: true });
    // Meal held in Jago (120.000) and Cash (10.000), then spent 40.000 from Mandiri.
    for (const [fund, amount] of [[jago, 120_000], [cash, 10_000]] as const)
      expect(await rec({ type: "transfer", sourceAccountId: fund, destAccountId: fund, sourceEnvelopeId: unallocated, destEnvelopeId: meal, amount })).toEqual({ ok: true });
    expect(await rec({ type: "expense", sourceAccountId: mandiri, destAccountId: external, sourceEnvelopeId: meal, amount: 40_000 })).toEqual({ ok: true });

    const [cycle] = await me.cycles();
    const pairs = async () => pairBalances(accts, await me.transactions(cycle.id));
    const before = await pairs();
    expect(await me.combineBudget(meal, mandiri)).toMatch(/holds nothing/);
    expect(await me.combineBudget(unallocated, jago)).toMatch(/doesn't exist/);
    // Picking Cash, which holds only 10.000: it pays that much, and 30.000 stays overspent in Mandiri.
    expect(await me.combineBudget(meal, cash)).toBeNull();
    let now = await pairs();
    expect([now.get(`${cash}|${meal}`), now.get(`${mandiri}|${meal}`), now.get(`${jago}|${meal}`)]).toEqual([0, -30_000, 120_000]);
    expect(await me.combineBudget(meal, jago)).toBeNull();
    now = await pairs();
    expect([now.get(`${jago}|${meal}`), now.get(`${mandiri}|${meal}`)]).toEqual([90_000, 0]);
    expect(await me.combineBudget(meal, jago)).toMatch(/isn't split/);
    // Fund and Budget totals are what they were.
    const sum = (m: Map<string, number>, side: 0 | 1, id: string) => [...m].filter(([k]) => k.split("|")[side] === id).reduce((t, [, v]) => t + v, 0);
    for (const f of [jago, cash, mandiri]) expect(sum(now, 0, f)).toBe(sum(before, 0, f));
    expect(sum(now, 1, meal)).toBe(sum(before, 1, meal));
  });

  it("archives a Budget only after moving what it holds to Unallocated, and restores it", async () => {
    const me = scopedTo(db, (await seedUser(db, "archiver", "hash")).userId);
    const date = (await import("../calendar")).today();
    expect(await me.startCycle(date, date, Number(date.slice(8)))).toBeNull();
    const accts = await me.accounts();
    const [jago, mandiri, external] = ["Jago", "Mandiri"].map((n) => accts.find((a) => a.name === n)!.id).concat(accts.find((a) => a.kind === "external")!.id);
    const envs = await me.envelopes();
    const [meal, holiday, unallocated] = [envs.find((e) => e.name === "Meal")!.id, envs.find((e) => e.name === "Gifts")!.id, envs.find((e) => e.isSystem)!.id];
    const rec = (over: object) => me.addTransaction({ id: crypto.randomUUID(), item: "x", date, amount: 1, ...over });
    for (const fund of [jago, mandiri]) expect(await rec({ type: "income", sourceAccountId: external, destAccountId: fund, amount: 200_000 })).toEqual({ ok: true });
    // Meal holds 120.000 in Jago and is 40.000 overspent in Mandiri.
    expect(await rec({ type: "transfer", sourceAccountId: jago, destAccountId: jago, sourceEnvelopeId: unallocated, destEnvelopeId: meal, amount: 120_000 })).toEqual({ ok: true });
    expect(await rec({ type: "expense", sourceAccountId: mandiri, destAccountId: external, sourceEnvelopeId: meal, amount: 40_000 })).toEqual({ ok: true });
    const sub = (await me.subcategories()).find((s) => s.defaultEnvelopeId === meal);

    const [cycle] = await me.cycles();
    const pairs = async () => pairBalances(accts, await me.transactions(cycle.id));
    const before = await pairs();
    expect(await me.archiveEnvelope(unallocated, true, true)).toMatch(/can't be archived/);
    expect(await me.archiveEnvelope(meal, true)).toMatch(/still holds money/);
    expect((await me.envelopes()).find((e) => e.id === meal)!.archived).toBe(false);
    expect(await me.archiveEnvelope(meal, true, true)).toBeNull();
    const now = await pairs();
    expect([now.get(`${jago}|${meal}`), now.get(`${mandiri}|${meal}`)]).toEqual([0, 0]);
    expect([now.get(`${jago}|${unallocated}`), now.get(`${mandiri}|${unallocated}`)]).toEqual([
      (before.get(`${jago}|${unallocated}`) ?? 0) + 120_000,
      (before.get(`${mandiri}|${unallocated}`) ?? 0) - 40_000,
    ]);
    expect((await me.envelopes()).find((e) => e.id === meal)!.archived).toBe(true);
    if (sub) expect((await me.subcategories()).find((s) => s.id === sub.id)!.defaultEnvelopeId).toBeNull();
    // Nothing held: archives without asking.
    expect(await me.archiveEnvelope(holiday, true)).toBeNull();
    expect(await me.archiveEnvelope(meal, false)).toBeNull();
    expect((await me.envelopes()).find((e) => e.id === meal)!.archived).toBe(false);
  });

  it("records an expense paid out of what someone owes as their repayment into the same Fund", async () => {
    const me = scopedTo(db, (await seedUser(db, "owedpay", "hash")).userId);
    const date = (await import("../calendar")).today();
    expect(await me.startCycle(date, date, Number(date.slice(8)))).toBeNull();
    const accts = await me.accounts();
    const [jago, cash, external] = ["Jago", "Cash"].map((n) => accts.find((a) => a.name === n)!.id).concat(accts.find((a) => a.kind === "external")!.id);
    const meal = (await me.envelopes()).find((e) => e.name === "Meal")!.id;
    expect(await me.addTransaction({ id: crypto.randomUUID(), item: "Pay", type: "income", sourceAccountId: external, destAccountId: jago, amount: 500_000, date })).toEqual({ ok: true });
    expect(await me.addBorrow({ person: "Budi", direction: "out", item: "Loan", amount: 100_000, date, sourceAccountId: jago, envelopeId: meal })).toBeNull();

    const expense = { item: "Lunch", type: "expense", sourceAccountId: cash, destAccountId: external, amount: 30_000, date };
    expect(await me.addTransaction({ ...expense, id: crypto.randomUUID(), paidBy: "Ani" })).toMatchObject({ message: expect.stringMatching(/doesn't owe/) });
    expect(await me.addTransaction({ ...expense, id: crypto.randomUUID(), paidBy: "Budi", amount: 150_000 })).toMatchObject({ message: expect.stringMatching(/owes you only/) });
    const id = crypto.randomUUID();
    expect(await me.addTransaction({ ...expense, id, paidBy: "Budi" })).toEqual({ ok: true });
    // Resent from the offline queue: saved once, repayment included.
    expect(await me.addTransaction({ ...expense, id, paidBy: "Budi" })).toEqual({ ok: true });

    const [cycle] = await me.cycles();
    const txns = await me.transactions(cycle.id);
    expect(accountBalances(accts, txns).get(cash)).toBe(0);
    const rows = (await me.borrows()).filter((b) => b.lender === "Budi");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, amount: -30_000, item: "Lunch", sourceAccountId: cash });
    // The repayment goes back into Meal, the Budget the loan left.
    expect(txns.find((t) => t.borrowId === id)).toMatchObject({ type: "income", destAccountId: cash, destEnvelopeId: meal, amount: 30_000 });
    expect(await me.deleteBorrow(id)).toBe(true);
  });

  it("pushes due reminders once a local day at the user's hour, and drops devices that are gone", async () => {
    const userId = (await seedUser(db, "pusher", "hash")).userId;
    const me = scopedTo(db, userId);
    expect(await me.setReminders({ timeZone: "Mars/Olympus" })).toMatch(/time zone/);
    expect(await me.setReminders({ remindNoRecordDays: 0 })).toMatch(/1 to 14/);
    expect(await me.savePushSubscription({ endpoint: "http://insecure.example/x", keys: { p256dh: "k", auth: "a" } })).toMatch(/can't/);

    // Ten days from now nothing has been recorded or counted, so both reminders are due.
    const later = new Date(Date.now() + 10 * 86_400_000);
    const zone = "America/New_York";
    const { hour, date } = localNow(zone, later);
    expect(await me.startCycle(addDaysIso(date, -12), addDaysIso(date, -12), 25)).toBeNull();
    const [cash, external] = await me.accounts().then((a) => [a.find((x) => x.name === "Cash")!.id, a.find((x) => x.kind === "external")!.id]);
    expect(await me.addTransaction({ id: crypto.randomUUID(), item: "Pay", type: "income", sourceAccountId: external, destAccountId: cash, amount: 1_000, date: addDaysIso(date, -12) })).toEqual({ ok: true });
    expect(await me.setReminders({ timeZone: zone, remindHour: (hour + 1) % 24, remindNoRecordDays: 3 })).toBeNull();
    for (const endpoint of ["https://push.example/live", "https://push.example/gone"])
      expect(await me.savePushSubscription({ endpoint, keys: { p256dh: "key", auth: "auth" } })).toBeNull();

    const sent: { endpoint: string; payload: string }[] = [];
    const send = async (sub: { endpoint: string }, payload: string) => {
      if (sub.endpoint.endsWith("gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      sent.push({ endpoint: sub.endpoint, payload });
    };
    // Not their hour yet: nothing goes out.
    expect((await sendDueReminders(db, send, later)).sent).toBe(0);
    expect(await me.setReminders({ remindHour: hour })).toBeNull();
    expect((await sendDueReminders(db, send, later)).sent).toBe(1);
    const body = JSON.parse(sent[0].payload);
    expect(body).toMatchObject({ title: "fintrace", url: "/record" });
    expect(body.body).toMatch(/^Nothing recorded since .+\nCount Cash/);
    // The gone device was removed, and a second run the same local day sends nothing.
    expect((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).map((x) => x.endpoint)).toEqual(["https://push.example/live"]);
    expect((await sendDueReminders(db, send, later)).sent).toBe(0);
    expect(await me.deletePushSubscription("https://push.example/live")).toBeNull();
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId))).toEqual([]);
  });

  it("gives a new Budget its own hue and keeps hues through a reorder", async () => {
    expect(await dal.saveEnvelope(null, { name: "Holiday" })).toBeNull();
    const before = await dal.envelopes();
    const holiday = before.find((e) => e.name === "Holiday")!;
    // 13 seeded Budgets use hues 0 to 5 round-robin, so the least used is 1.
    expect(holiday.hue).toBe(1);
    expect(await dal.saveEnvelope(holiday.id, { icon: "travel", hue: 4 })).toBeNull();
    expect((await dal.envelopes()).find((e) => e.id === holiday.id)).toMatchObject({ name: "Holiday", icon: "travel", hue: 4 });
    expect(await dal.saveEnvelope(holiday.id, { hue: 1 })).toBeNull();
    expect(await dal.reorder("envelopes", before.map((e) => e.id).reverse())).toBeNull();
    const after = await dal.envelopes();
    expect(after[0].name).toBe("Holiday");
    expect(after.map((e) => [e.id, e.hue]).sort()).toEqual(before.map((e) => [e.id, e.hue]).sort());
    expect(await dal.reorder("envelopes", after.map((e) => e.id).slice(1))).toMatch(/changed/);
    const bobEnv = (await scopedTo(db, bob).envelopes())[0].id;
    expect(await dal.reorder("envelopes", [...after.map((e) => e.id).slice(1), bobEnv])).toMatch(/changed/);
  });

  it("deletes only unused, non-system Budgets", async () => {
    const envs = await dal.envelopes();
    expect(await dal.deleteEnvelope(envs.find((e) => e.isSystem)!.id)).toMatch(/can't be deleted/);
    expect(await dal.deleteEnvelope(envs.find((e) => e.name === "Holiday")!.id)).toBeNull();
    expect(await scopedTo(db, bob).deleteEnvelope(envs.find((e) => e.name === "Meal")!.id)).toMatch(/doesn't exist/);
  });

  it("edits Funds and subcategories but not External or another user's rows", async () => {
    const accts = await dal.accounts();
    expect(await dal.saveAccount(cash, { minBalance: 20_000, countsAsUsable: false })).toBeNull();
    expect((await dal.accounts()).find((a) => a.id === cash)).toMatchObject({ minBalance: 20_000, countsAsUsable: false });
    expect(await dal.saveAccount(accts.find((a) => a.kind === "external")!.id, { name: "Shop" })).toMatch(/can't be changed/);
    expect(await scopedTo(db, bob).saveAccount(cash, { name: "Mine" })).toMatch(/can't be changed/);
    expect(await dal.saveAccount(cash, { icon: "coins", hue: 3 })).toBeNull();
    expect((await dal.accounts()).find((a) => a.id === cash)).toMatchObject({ icon: "coins", hue: 3 });
    expect(await dal.saveAccount(cash, { icon: "<script>" })).not.toBeNull();
    expect(await dal.saveAccount(cash, { hue: 6 })).not.toBeNull();
    const sub = (await dal.subcategories()).find((s) => s.name === "Meal")!;
    const meal = (await dal.envelopes()).find((e) => e.name === "Meal")!.id;
    expect(await dal.saveSubcategory(sub.id, sub.categoryId, { defaultEnvelopeId: meal })).toBeNull();
    const bobMeal = (await scopedTo(db, bob).envelopes()).find((e) => e.name === "Meal")!.id;
    expect(await dal.saveSubcategory(sub.id, sub.categoryId, { defaultEnvelopeId: bobMeal })).toMatch(/your Budgets/);
  });

  it("stores pay day and shortcuts, refusing clashes and typing-hostile keys", async () => {
    expect(await dal.setPayDay(28)).toBeNull();
    expect(await dal.setPayDay(32)).toMatch(/1 to 31/);
    expect(await dal.setShortcuts({ ...DEFAULT_SHORTCUTS, openQuickRecord: "n" })).toBeNull();
    expect(await dal.settings()).toMatchObject({ defaultPayDay: 28, shortcuts: { openQuickRecord: "n" } });
    expect(await dal.setShortcuts({ ...DEFAULT_SHORTCUTS, close: "mod+enter" })).toMatch(/share/);
    expect(await dal.setShortcuts({ ...DEFAULT_SHORTCUTS, close: "x" })).toMatch(/Ctrl/);
    expect(await dal.setPageSize(100)).toBeNull();
    expect(await dal.setPageSize(37)).toMatch(/page sizes/);
    expect(await dal.settings()).toMatchObject({ defaultPayDay: 28, pageSize: 100 });
  });

  it("lets an admin add and reset users, and delete anyone else with all their data", async () => {
    expect(await createUser(db, { username: "Erin", password: "short", email: "", isAdmin: false })).toMatch(/8 characters/);
    expect(await createUser(db, { username: "alice", password: "long enough", email: "", isAdmin: false })).toMatch(/taken/);
    expect(await createUser(db, { username: " Erin ", password: "long enough", email: "", isAdmin: false })).toBeNull();
    const erin = (await listUsers(db)).find((u) => u.username === "erin")!;
    expect(erin).toMatchObject({ email: null, isAdmin: false });
    expect((await scopedTo(db, erin.id).envelopes()).length).toBeGreaterThan(0);
    expect(await resetPassword(db, erin.id, "another one")).toBeNull();
    expect(await changePassword(db, erin.id, "long enough", "third one!")).toMatch(/current password/);
    expect(await changePassword(db, erin.id, "another one", "third one!")).toBeNull();
    expect(await renameUser(db, erin.id, "alice")).toMatch(/taken/);
    expect(await renameUser(db, erin.id, "x")).toMatch(/3 to 32/);
    expect(await renameUser(db, erin.id, "erin")).toBeNull();
    expect(await renameUser(db, erin.id, "Erin.K")).toBeNull();
    expect((await listUsers(db)).find((u) => u.id === erin.id)?.username).toBe("erin.k");

    expect(await deleteUser(db, dave, dave)).toMatch(/yourself/);
    const [cycle] = await dal.cycles();
    expect((await dal.reconciliations(cycle.id)).length).toBeGreaterThan(0);
    expect(await deleteUser(db, dave, alice)).toBeNull();
    expect(await db.select().from(cycles).where(eq(cycles.userId, dave))).toEqual([]);
    expect(await deleteUser(db, dave, alice)).toMatch(/no longer exists/);
  });
});

describe("borrow share links", () => {
  it("show one person their rows only, change on New link and stop on Stop", async () => {
    const dal = scopedTo(db, alice);
    await db.insert(borrows).values([
      { userId: alice, lender: "Me", lendee: "Brother", item: "Lunch", amount: 50_000, date: "2026-12-01" },
      { userId: alice, lender: "Brother", lendee: "Me", item: "Paid back", amount: -20_000, date: "2026-12-05" },
      { userId: alice, lender: "Me", lendee: "Cousin", item: "Fuel", amount: 30_000, date: "2026-12-02" },
      { userId: bob, lender: "Me", lendee: "Brother", item: "Bob's loan", amount: 99_000, date: "2026-12-03" },
    ]);
    expect(await dal.shareBorrows("Nobody")).toBe("Nothing to share with them");
    expect(await dal.shareBorrows("Brother")).toBeNull();
    const [first] = await dal.borrowShares();
    expect(first.token).toMatch(/^[\w-]{32}$/);

    const shared = await sharedBorrows(db, first.token);
    expect(shared?.person).toBe("Brother");
    expect(shared?.rows.map((r) => r.item).sort()).toEqual(["Lunch", "Paid back"]);
    expect(await scopedTo(db, bob).borrowShares()).toEqual([]);

    await dal.shareBorrows("Brother");
    const [second] = await dal.borrowShares();
    expect(second.token).not.toBe(first.token);
    expect(await sharedBorrows(db, first.token)).toBeNull();

    expect(await dal.stopSharing("Brother")).toBe(true);
    expect(await sharedBorrows(db, second.token)).toBeNull();
    expect(await sharedBorrows(db, "../../etc")).toBeNull();
  });
});

describe("wishes linked to the plan and records", () => {
  it("ticks a one-off wish when paid, keeps repeating ones, and skips bought wishes when copying", async () => {
    const owner = (await seedUser(db, "wisher", "hash")).userId;
    const dal = scopedTo(db, owner);
    const accts = await dal.accounts();
    const cash = accts.find((a) => a.name === "Cash")!.id;
    const external = accts.find((a) => a.kind === "external")!.id;
    expect(await dal.startCycle("2034-01-25", "2034-01-25", 25)).toBeNull();
    const first = (await dal.cycleOn("2034-01-26"))!;
    const wish = (item: string, time = "Once") => ({ id: crypto.randomUUID(), item, price: 300_000, time });
    const keyboard = wish("Keyboard");
    const desk = wish("Desk");
    const gym = wish("Gym", "Monthly");
    for (const w of [keyboard, desk, gym]) expect(await dal.saveWish(w)).toBeNull();
    const acquired = async () => Object.fromEntries((await dal.wishlist()).map((w) => [w.item, w.acquired]));
    const spend = (over: object) => ({ id: crypto.randomUUID(), type: "expense", sourceAccountId: cash, destAccountId: external, amount: 300_000, date: "2034-01-26", ...over });

    // Planned from the wishlist, then recorded from the plan: the record links through the plan item.
    const planned = { id: crypto.randomUUID(), item: "Keyboard", type: "expense", sourceAccountId: cash, destAccountId: external, amount: 300_000, wishlistId: keyboard.id };
    expect(await dal.savePlanItem(first.id, planned, "add")).toEqual({ ok: true });
    expect(await dal.savePlanItem(first.id, { ...planned, id: crypto.randomUUID(), item: "Desk", wishlistId: desk.id }, "add")).toEqual({ ok: true });
    const paid = spend({ item: "Keyboard", planItemId: planned.id });
    expect((await dal.addTransaction(paid)).ok).toBe(true);
    expect((await dal.wishLinks(first.id)).paid.has(keyboard.id)).toBe(true);
    // Bought straight from the wishlist, and a repeating one paid this cycle.
    expect((await dal.addTransaction(spend({ item: "Gym", wishlistId: gym.id }))).ok).toBe(true);
    expect(await acquired()).toEqual({ Keyboard: true, Desk: false, Gym: false });

    // Deleting the only record puts the wish back; another user's wish can't be linked.
    expect(await dal.deleteTransaction(paid.id)).toBe(true);
    expect((await acquired()).Keyboard).toBe(false);
    expect((await dal.addTransaction(spend({ item: "Keyboard", planItemId: planned.id }))).ok).toBe(true);
    expect((await scopedTo(db, bob).addTransaction({ ...spend({ item: "Steal" }), wishlistId: keyboard.id })).ok).toBe(false);

    // The next cycle's copied plan drops the bought Keyboard and keeps Desk's link.
    expect(await dal.startCycle("2034-02-25", "2034-02-25", 25)).toBeNull();
    const next = (await dal.cycleOn("2034-02-26"))!;
    expect(await dal.copyPreviousPlan(next.id)).toBeNull();
    expect((await dal.planItems(next.id)).map((p) => [p.item, p.wishlistId])).toEqual([["Desk", desk.id]]);
  });
});

describe("plan order", () => {
  it("saves a new order for an open cycle's whole plan only", async () => {
    const owner = (await seedUser(db, "orderer", "hash")).userId;
    const dal = scopedTo(db, owner);
    const accts = await dal.accounts();
    const cash = accts.find((a) => a.name === "Cash")!.id;
    const external = accts.find((a) => a.kind === "external")!.id;
    expect(await dal.startCycle("2035-01-25", "2035-01-25", 25)).toBeNull();
    const cycle = (await dal.cycleOn("2035-01-26"))!;
    const add = (item: string) => dal.savePlanItem(cycle.id, { id: crypto.randomUUID(), item, type: "expense", sourceAccountId: cash, destAccountId: external, amount: 1_000 }, "add");
    for (const item of ["Rent", "Food", "Fuel"]) expect(await add(item)).toEqual({ ok: true });
    const ids = (await dal.planItems(cycle.id)).map((p) => p.id);

    expect(await dal.reorderPlan(cycle.id, [ids[2], ids[0], ids[1]])).toBeNull();
    expect((await dal.planItems(cycle.id)).map((p) => p.item)).toEqual(["Fuel", "Rent", "Food"]);
    // Part of the list, a repeat, or someone else's cycle is refused.
    expect(await dal.reorderPlan(cycle.id, [ids[0], ids[1]])).toMatch(/Reload/);
    expect(await dal.reorderPlan(cycle.id, [ids[0], ids[0], ids[1]])).toMatch(/Reload/);
    expect(await scopedTo(db, bob).reorderPlan(cycle.id, ids)).toMatch(/doesn't exist/);
  });
});
