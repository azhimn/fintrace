// What fintrace should remind a user about today. Pure: the Overview banner and the hourly push
// both call it with facts read from the database, in the user's own local dates.
import { daysBetween } from "./calendar";
import { formatDate, formatMoney } from "./format";

export type ReminderFacts = {
  /** The user's local date today. */
  today: string;
  noRecordDays: number;
  countDays: number;
  /** Local date the newest record was entered on, or null when there are none. */
  lastRecord: string | null;
  /** Own, non-archived Funds with the local date of their newest count. */
  funds: { name: string; lastCounted: string | null }[];
  /** Savings Budgets with a goal and a date. */
  goals: { name: string; goal: number; held: number; goalDate: string }[];
};

export type Reminder = { kind: "record" | "count" | "goal"; text: string; href: string };

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

// Today isn't over, so only whole days count: "1 day" fires after a full day with nothing, not the day after the last one.
const missed = (last: string, today: string) => daysBetween(last, today) - 1;

export function reminders(f: ReminderFacts): Reminder[] {
  const out: Reminder[] = [];
  if (f.lastRecord && missed(f.lastRecord, f.today) >= f.noRecordDays)
    out.push({ kind: "record", text: `Nothing recorded since ${formatDate(f.lastRecord)}`, href: "/record" });
  const due = f.funds.filter((x) => !x.lastCounted || missed(x.lastCounted, f.today) >= f.countDays).map((x) => x.name);
  if (due.length) out.push({ kind: "count", text: `Count ${list(due)}: not counted for ${days(f.countDays)}`, href: "/reconcile" });
  for (const g of f.goals) {
    if (g.goalDate < f.today && g.held < g.goal)
      out.push({ kind: "goal", text: `${g.name} is past its goal date with ${formatMoney(g.goal - g.held)} to go`, href: "/budgets" });
  }
  return out;
}
