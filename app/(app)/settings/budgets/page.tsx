import type { Metadata } from "next";
import { BudgetSettings } from "@/components/settings/lists";
import { Band } from "@/components/shell/band";
import { Section } from "@/components/shell/bits";
import { today } from "@/lib/calendar";
import { pairBalances } from "@/lib/finance";
import { getDal } from "@/lib/session";

export const metadata: Metadata = { title: "Budgets · Settings" };

export default async function BudgetsSettingsPage() {
  const dal = await getDal();
  const [envelopes, accounts, cycle] = await Promise.all([dal.envelopes(), dal.accounts(), dal.cycleOn(today())]);
  // What each Budget holds today, so Archive can ask before moving it to Unallocated.
  const held = new Map<string, number>();
  if (cycle?.status === "open") {
    for (const [key, amount] of pairBalances(accounts, await dal.transactions(cycle.id))) {
      const envelope = key.split("|")[1];
      if (amount) held.set(envelope, (held.get(envelope) ?? 0) + amount);
    }
  }

  return (
    <>
      <Band>
        <h1 className="mt-3 text-[1.375rem] font-medium">Budgets</h1>
      </Band>

      <main className="mx-auto max-w-5xl px-5 lg:px-8">
        <Section title="Your Budgets">
          <BudgetSettings
            budgets={envelopes.map((e) => ({
              id: e.id,
              name: e.name,
              isSystem: e.isSystem,
              hue: e.hue,
              icon: e.icon,
              isSavings: e.isSavings,
              goal: e.goal,
              goalDate: e.goalDate,
              archived: e.archived,
              held: held.get(e.id) ?? null,
            }))}
          />
          <p className="mt-2 px-1 text-sm text-muted-foreground">
            Each Budget keeps its colour when you move it. One with records stays; archive it instead. A savings Budget is
            left out of Usable funds and can have a goal: an amount, and a date to reach it by.
          </p>
        </Section>
      </main>
    </>
  );
}
