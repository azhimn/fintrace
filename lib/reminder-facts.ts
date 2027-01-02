import "server-only";
import { localNow } from "./calendar";
import type { Dal } from "./dal";
import { envelopeBalances } from "./finance";
import { reminders } from "./reminders";

/** What to remind this user about now, read in their own time zone. */
export async function remindersFor(dal: Dal, now = new Date()) {
  const [s, accounts, envelopes, cycles, facts] = await Promise.all([
    dal.settings(),
    dal.accounts(),
    dal.envelopes(),
    dal.cycles(),
    dal.reminderFacts(),
  ]);
  const zone = s?.timeZone ?? "Asia/Jakarta";
  const { date } = localNow(zone, now);
  const local = (at: Date | null | undefined) => (at ? localNow(zone, at).date : null);
  const goals = envelopes.filter((e) => e.isSavings && e.goal && e.goalDate && !e.archived);
  const cycle = cycles.find((c) => c.startDate <= date && c.endDate >= date) ?? cycles[0];
  const held = goals.length && cycle ? envelopeBalances(goals.map((e) => e.id), await dal.transactions(cycle.id), [], accounts) : null;
  return reminders({
    today: date,
    noRecordDays: s?.remindNoRecordDays ?? 2,
    countDays: s?.remindCountDays ?? 7,
    lastRecord: local(facts.lastRecordAt),
    funds: accounts
      .filter((a) => a.kind !== "external" && !a.archived)
      .map((a) => ({ name: a.name, lastCounted: local(facts.lastCounts.get(a.id)) })),
    goals: goals.map((e) => ({ name: e.name, goal: e.goal!, goalDate: e.goalDate!, held: held?.get(e.id)?.remaining ?? 0 })),
  });
}
