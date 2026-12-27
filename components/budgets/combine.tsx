"use client";

import { useState } from "react";
import { combineBudget } from "@/app/(app)/actions";
import { fieldClass, useAction } from "@/components/shell/action";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";

/**
 * Inside a split Budget's By Fund list: pick the Fund that pays the negative shares back, then
 * Combine. The largest holder is picked first, the same as Close cycle.
 */
export function CombineSplit({ budgetId, name, payers, short }: { budgetId: string; name: string; payers: { id: string; name: string; amount: number }[]; short: number }) {
  const [payer, setPayer] = useState(payers[0].id);
  const { run, pending, alert } = useAction();
  const held = payers.find((p) => p.id === payer)!.amount;
  return (
    <div className="mt-2 flex flex-col gap-2 border-t border-divider px-3 pt-2 pb-2.5">
      <p className="text-xs text-muted-foreground">
        {formatMoney(short)} was spent from Funds that don&apos;t hold {name}. Combine pays it back from one that does, through each
        Fund&apos;s Unallocated.
        {held < short && ` This one covers ${formatMoney(held)}; the rest stays overspent.`}
      </p>
      <div className="flex gap-2">
        {payers.length > 1 && (
          <label className="min-w-0 flex-1">
            <span className="sr-only">Fund that pays</span>
            <select value={payer} disabled={pending} onChange={(e) => setPayer(e.target.value)} className={fieldClass}>
              {payers.map((p) => (
                <option key={p.id} value={p.id}>
                  From {p.name} · {formatMoney(p.amount)}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => run(() => combineBudget(budgetId, payer), `Combined ${name}`)}
          className="h-11 px-4 text-[0.9375rem]"
        >
          Combine{payers.length === 1 && ` from ${payers[0].name}`}
        </Button>
      </div>
      {alert}
    </div>
  );
}
