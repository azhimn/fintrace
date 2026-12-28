import { describe, expect, it } from "vitest";
import { localNow } from "./calendar";
import { reminders, type ReminderFacts } from "./reminders";

const base: ReminderFacts = { today: "2026-12-27", noRecordDays: 2, countDays: 7, lastRecord: "2026-12-26", funds: [], goals: [] };

describe("reminders", () => {
  it("stays quiet when everything is recent", () => {
    expect(reminders({ ...base, funds: [{ name: "Jago", lastCounted: "2026-12-21" }] })).toEqual([]);
  });

  it("flags days without records at the user's threshold", () => {
    // Recorded on the 24th: the 25th and 26th went by with nothing, so 2 days is due on the 27th.
    expect(reminders({ ...base, lastRecord: "2026-12-24" })).toEqual([{ kind: "record", text: "Nothing recorded since Thu, Dec 24", href: "/record" }]);
    expect(reminders({ ...base, lastRecord: "2026-12-24", noRecordDays: 3 })).toEqual([]);
    // Recorded yesterday (even late at night): with 1 day, today's reminder stays quiet.
    expect(reminders({ ...base, noRecordDays: 1, lastRecord: "2026-12-26" })).toEqual([]);
    expect(reminders({ ...base, noRecordDays: 1, lastRecord: "2026-12-25" })).toHaveLength(1);
    expect(reminders({ ...base, lastRecord: null })).toEqual([]);
  });

  it("lists Funds not counted in time, including never counted", () => {
    const funds = [
      { name: "Jago", lastCounted: "2026-12-20" },
      { name: "Cash", lastCounted: null },
      { name: "Dana", lastCounted: "2026-12-19" },
      { name: "Mandiri", lastCounted: "2026-11-01" },
      { name: "Gopay", lastCounted: null },
    ];
    expect(reminders({ ...base, funds })).toEqual([
      { kind: "count", text: "Count Cash, Dana and 2 more: not counted for 7 days", href: "/reconcile" },
    ]);
    expect(reminders({ ...base, funds: funds.slice(0, 2) })[0].text).toBe("Count Cash: not counted for 7 days");
    // Counted 2 days ago with a 2-day setting: one whole day has passed, so not yet.
    expect(reminders({ ...base, countDays: 2, funds: [{ name: "Jago", lastCounted: "2026-12-25" }] })).toEqual([]);
    expect(reminders({ ...base, countDays: 2, funds: [{ name: "Jago", lastCounted: "2026-12-24" }] })).toHaveLength(1);
  });

  it("flags a goal past its date only while money is still missing", () => {
    const goals = [
      { name: "Tuition", goal: 1_000_000, held: 400_000, goalDate: "2026-12-01" },
      { name: "Trip", goal: 1_000_000, held: 1_000_000, goalDate: "2026-12-01" },
      { name: "Laptop", goal: 1_000_000, held: 0, goalDate: "2027-01-01" },
    ];
    const texts = reminders({ ...base, goals }).map((r) => r.text);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Tuition is past its goal date with Rp\s600\.000 to go$/);
  });
});

describe("localNow", () => {
  it("gives the date and hour in the user's zone", () => {
    const at = new Date("2026-12-27T13:30:00Z");
    expect(localNow("Asia/Jakarta", at)).toEqual({ date: "2026-12-27", hour: 20 });
    expect(localNow("America/New_York", at)).toEqual({ date: "2026-12-27", hour: 8 });
    expect(localNow("Pacific/Kiritimati", new Date("2026-12-27T23:00:00Z"))).toEqual({ date: "2026-12-28", hour: 13 });
  });
});
