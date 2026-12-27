import { describe, expect, it } from "vitest";
import { localNow } from "./calendar";
import { reminders, type ReminderFacts } from "./reminders";

const base: ReminderFacts = { today: "2026-12-27", noRecordDays: 2, countDays: 7, lastRecord: "2026-12-26", funds: [], goals: [] };

describe("reminders", () => {
  it("stays quiet when everything is recent", () => {
    expect(reminders({ ...base, funds: [{ name: "Jago", lastCounted: "2026-12-21" }] })).toEqual([]);
  });

  it("flags days without records at the user's threshold", () => {
    expect(reminders({ ...base, lastRecord: "2026-12-25" })).toEqual([{ kind: "record", text: "Nothing recorded for 2 days", href: "/record" }]);
    expect(reminders({ ...base, lastRecord: "2026-12-25", noRecordDays: 3 })).toEqual([]);
    expect(reminders({ ...base, lastRecord: null })).toEqual([]);
  });

  it("lists Funds not counted in time, including never counted", () => {
    const funds = [
      { name: "Jago", lastCounted: "2026-12-20" },
      { name: "Cash", lastCounted: null },
      { name: "Dana", lastCounted: "2026-12-26" },
      { name: "Mandiri", lastCounted: "2026-11-01" },
      { name: "Gopay", lastCounted: null },
    ];
    expect(reminders({ ...base, funds })).toEqual([
      { kind: "count", text: "Count Jago, Cash and 2 more: not counted in 7 days", href: "/reconcile" },
    ]);
    expect(reminders({ ...base, funds: funds.slice(0, 2) })[0].text).toBe("Count Jago and Cash: not counted in 7 days");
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
