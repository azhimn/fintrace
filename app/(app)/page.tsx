import type { Metadata } from "next";
import Link from "next/link";
import { ArrangeSection } from "@/components/overview/arrange";
import { RecentList } from "@/components/overview/recent-list";
import { NeedsWants } from "@/components/overview/needs-wants";
import { AddressWindow, Band } from "@/components/shell/band";
import { Breakdown, breakdownOf, Empty, IconBadge, Money, Section } from "@/components/shell/bits";
import { daysBetween, today } from "@/lib/calendar";
import {
  accountBalances,
  cycleDays,
  envelopeBalances,
  goalPace,
  needsVsWants,
  pairBalances,
  projectedRemainder,
  savingsHeld,
  totalFunds,
  usableFunds,
} from "@/lib/finance";
import { formatDate, formatMoney } from "@/lib/format";
import { envelopeHue, hueVar } from "@/lib/hue";
import { iconOf } from "@/lib/icons";
import { rowToInput } from "@/lib/record";
import { remindersFor } from "@/lib/reminder-facts";
import { getDal } from "@/lib/session";

export const metadata: Metadata = { title: "Overview" };

function daysLeft(end: string, date: string) {
  const left = daysBetween(date, end);
  if (left < 0) return `ended ${formatDate(end)}`;
  if (left === 0) return "last day";
  return `${left} ${left === 1 ? "day" : "days"} left`;
}

export default async function OverviewPage() {
  const dal = await getDal();
  const date = today();
  const [cycles, accounts, envelopes, subcategories, recent, due] = await Promise.all([
    dal.cycles(),
    dal.accounts(),
    dal.envelopes(),
    dal.subcategories(),
    dal.recentTransactions(10),
    remindersFor(dal),
  ]);
  // The cycle holding today, or the latest one when today is past it.
  const cycle = cycles.find((c) => c.startDate <= date && c.endDate >= date) ?? cycles[0];
  const [txns, plan] = cycle ? await Promise.all([dal.transactions(cycle.id), dal.planItems(cycle.id)]) : [[], []];

  const balances = accountBalances(accounts, txns);
  const savingsIds = new Set(envelopes.filter((e) => e.isSavings).map((e) => e.id));
  const pairs = pairBalances(accounts, txns);
  const budgetNames = new Map(envelopes.map((e) => [e.id, e.name]));
  const inSavings = savingsHeld(accounts, pairs, savingsIds);
  const usable = usableFunds(accounts, balances) - inSavings;
  const total = totalFunds(balances);
  const own = accounts.filter((a) => a.kind !== "external" && !a.archived);
  const usableNames = own.filter((a) => a.countsAsUsable).map((a) => a.name);
  const budgets = envelopeBalances(
    envelopes.map((e) => e.id),
    txns,
    plan,
    accounts,
  );
  const active = envelopes.filter((e) => {
    const b = budgets.get(e.id)!;
    // An archived Budget only shows while it still holds money.
    return e.archived ? b.remaining !== 0 : b.planned || b.allocated || b.spent || b.movedOut;
  });
  const split = cycle ? needsVsWants(txns, subcategories, cycleDays(cycle)) : [];
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  const hues = new Map(envelopes.map((e) => [e.id, envelopeHue(e)]));

  return (
    <>
      <Band>
        <h1 className="mt-3 text-[1.375rem] font-medium">Overview</h1>
        <p className="mt-3 text-[0.8125rem]">
          {cycle ? (
            <>
              <span className="font-medium">{cycle.name}</span>
              <span className="text-kraft-ink"> · {daysLeft(cycle.endDate, date)}</span>
            </>
          ) : (
            <span className="text-kraft-ink">No pay cycle yet</span>
          )}
        </p>
        <AddressWindow label="Funds at a glance" className="mt-2">
          <p className="text-[0.8125rem] font-medium text-kraft-ink">
            Usable funds{usableNames.length > 0 && ` · ${usableNames.join(", ")}`}
          </p>
          <Money value={usable} className="mt-0.5 block text-[2.125rem] leading-tight font-semibold tracking-[-0.01em]" />
          {inSavings > 0 && <p className="text-[0.8125rem] text-kraft-ink">After {formatMoney(inSavings)} kept in savings</p>}
          <dl className="mt-2 grid grid-cols-2 gap-3 text-[0.8125rem]">
            <div>
              <dt className="text-kraft-ink">Total funds</dt>
              <dd>
                <Money value={total} />
              </dd>
            </div>
            <div>
              <dt className="text-kraft-ink">Projected remainder</dt>
              <dd>{plan.length ? <Money value={projectedRemainder(plan, savingsIds)} /> : <span className="text-kraft-ink">No plan yet</span>}</dd>
            </div>
          </dl>
        </AddressWindow>
      </Band>

      <main className="mx-auto max-w-5xl px-5 lg:px-8">
        {due.length > 0 && (
          <ul aria-label="Reminders" className="mt-6 overflow-hidden rounded-panel bg-secondary/45">
            {due.map((r) => (
              <li key={r.text} className="border-t border-divider first:border-t-0">
                <Link href={r.href} className="flex min-h-11 items-center justify-between gap-4 px-4 py-2.5 text-[0.9375rem] hover:bg-accent">
                  <span>{r.text}</span>
                  <span className="shrink-0 text-sm text-muted-foreground">{r.kind === "record" ? "Record" : r.kind === "count" ? "Reconcile" : "Budgets"} ›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
          <div>
            <ArrangeSection
              title="Funds"
              list="accounts"
              order={accounts.map((a) => a.id)}
              rowClass="border-t border-divider px-4 py-3 text-[0.9375rem] first:border-t-0"
              empty={<Empty>No Funds yet. Run the seed command from the README to create the starting set.</Empty>}
              rows={own.map((a) => ({
                id: a.id,
                name: a.name,
                content: (
                  <>
                    <div className="flex items-center justify-between gap-4">
                      <span className="flex min-w-0 items-center gap-3">
                        <IconBadge icon={iconOf(a, "wallet")} hue={hueVar(a.hue)} />
                        <span className="min-w-0">
                          {a.name}
                          {(a.minBalance > 0 || !a.countsAsUsable) && (
                            <span className="mt-px block text-xs text-muted-foreground">
                              {a.minBalance > 0 ? `Keeps ${formatMoney(a.minBalance)} minimum` : "Not in usable funds"}
                            </span>
                          )}
                        </span>
                      </span>
                      <Money value={balances.get(a.id) ?? 0} />
                    </div>
                    <Breakdown label="By Budget" rows={breakdownOf(pairs, 0, a.id, budgetNames)} className="-mt-1.5 ml-11" />
                  </>
                ),
              }))}
            />

            <ArrangeSection
              title="Budgets"
              list="envelopes"
              order={envelopes.map((e) => e.id)}
              rowClass="border-t border-divider px-4 py-3 first:border-t-0"
              empty={<Empty>Nothing in a Budget yet. Record income, then use a Transfer to move it from Unallocated into a Budget.</Empty>}
              rows={active.map((e) => {
                const b = budgets.get(e.id)!;
                // A savings Budget fills toward its goal; the rest fill as they're spent.
                const used = e.isSavings ? (e.goal ? goalPace(e.goal, b.remaining, null, date).progress : 0) : b.overBudget ? 1 : Math.min(b.used ?? 0, 1);
                return {
                  id: e.id,
                  name: e.name,
                  content: (
                    <>
                      <div className="flex items-center justify-between gap-4 text-[0.9375rem]">
                        <span className="flex min-w-0 items-center gap-2">
                          <IconBadge icon={iconOf(e, "wallet")} hue={envelopeHue(e)} className="size-6" />
                          <span className="truncate">{e.name}</span>
                        </span>
                        {b.overBudget ? (
                          <span>
                            <Money value={b.remaining} /> <span className="text-sm text-destructive">over</span>
                          </span>
                        ) : (
                          <span>
                            <Money value={b.remaining} />{" "}
                            <span className="text-sm text-muted-foreground">{e.isSavings ? (e.goal ? `of ${formatMoney(e.goal)}` : "saved") : "left"}</span>
                          </span>
                        )}
                      </div>
                      <div
                        role="img"
                        aria-label={e.isSavings ? `${formatMoney(b.remaining)} saved${e.goal ? ` of ${formatMoney(e.goal)}` : ""}` : `${formatMoney(b.spent)} spent of ${formatMoney(b.allocated)}`}
                        className="mt-2 h-2 overflow-hidden rounded-full bg-track"
                      >
                        <div className="h-full rounded-full" style={{ width: `${used * 100}%`, background: b.overBudget ? "var(--destructive-soft)" : envelopeHue(e) }} />
                      </div>
                    </>
                  ),
                };
              })}
            />
          </div>

          <div>
            <Section title="Needs vs Wants">
              <NeedsWants split={split} />
            </Section>

            <Section title="Recent">
              {recent.length === 0 ? (
                <Empty>Nothing recorded yet. Your latest records show up here.</Empty>
              ) : (
                <RecentList
                  rows={recent.map((t) => ({
                    input: { ...rowToInput(t), date: t.date },
                    total: t.total ?? 0,
                    hue: hues.get((t.type === "income" ? t.destEnvelopeId : t.sourceEnvelopeId) ?? "") ?? "var(--track)",
                    meta: [
                      formatDate(t.date),
                      t.type === "income"
                        ? `Income to ${names.get(t.destAccountId)}`
                        : t.type === "transfer"
                          ? `${names.get(t.sourceAccountId)} to ${names.get(t.destAccountId)}`
                          : `${t.type === "saving" ? "Saving from " : ""}${names.get(t.sourceAccountId)}`,
                    ].join(" · "),
                  }))}
                />
              )}
            </Section>
          </div>
        </div>
      </main>
    </>
  );
}
