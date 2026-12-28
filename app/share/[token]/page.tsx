import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Money } from "@/components/shell/bits";
import { db } from "@/lib/db";
import { formatDate, formatMoney } from "@/lib/format";
import { sharedBorrows } from "@/lib/share";

// Anyone with the link can read it, so keep it out of search engines and other sites' logs.
export const metadata: Metadata = { title: "Borrows", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Row = NonNullable<Awaited<ReturnType<typeof sharedBorrows>>>["rows"][number];

/** A read-only page for the other person: what's between them and the owner, from their side. */
export default async function SharedBorrowsPage({ params }: PageProps<"/share/[token]">) {
  const shared = await sharedBorrows(db, (await params).token);
  if (!shared) notFound();
  const { owner, person, rows } = shared;
  const open = rows.filter((r) => !r.settled);
  const settled = rows.filter((r) => r.settled);
  // Positive amounts went from the owner to this person, so a positive total is what they owe.
  const net = open.reduce((s, r) => s + r.amount, 0);

  const list = (items: Row[]) => (
    <ul className="rounded-panel bg-panel">
      {items.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-4 border-t border-divider px-4 py-3 first:border-t-0">
          <span className="min-w-0">
            <span className="block truncate text-[0.9375rem]">{r.item}</span>
            <span className="block text-xs text-muted-foreground">
              {formatDate(r.date)} · {r.amount > 0 ? `${owner} to you` : `You to ${owner}`}
            </span>
          </span>
          <Money value={Math.abs(r.amount)} />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-kraft pt-[max(env(safe-area-inset-top),2rem)]">
        <div className="mx-auto w-full max-w-xl px-5 pb-6">
          <span className="text-base font-semibold">fintrace</span>
          <h1 className="mt-6 text-[1.375rem] font-medium">
            Between you and {owner}
          </h1>
          <div className="mt-3 rounded-panel bg-window px-4 py-3">
            <p className="text-[0.8125rem] font-medium text-kraft-ink">
              {net > 0 ? `You owe ${owner}` : net < 0 ? `${owner} owes you` : "You're even"}
            </p>
            <p className="mt-0.5 text-[2.125rem] leading-tight font-semibold tracking-[-0.01em]">
              <span className="figure">{formatMoney(Math.abs(net))}</span>
            </p>
          </div>
        </div>
      </header>
      <div className="flap" aria-hidden />
      <main className="mx-auto w-full max-w-xl px-5 pt-6 pb-10">
        <h2 className="mb-2 text-sm font-semibold">Open · {open.length}</h2>
        {open.length ? list(open) : <p className="rounded-panel bg-panel p-4 text-sm text-muted-foreground">Nothing open right now.</p>}
        {settled.length > 0 && (
          <details className="mt-6">
            <summary className="mb-2 cursor-pointer text-sm font-semibold">Settled · {settled.length}</summary>
            {list(settled)}
          </details>
        )}
        <p className="mt-6 text-xs text-muted-foreground">
          Shared by {owner} for {person}. Read-only; it updates when {owner} records something.
        </p>
      </main>
    </div>
  );
}
