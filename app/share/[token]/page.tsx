import { ArrowDownLeftIcon, ArrowUpRightIcon, CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Money, PageLink } from "@/components/shell/bits";
import { db } from "@/lib/db";
import { formatDate, formatMoney } from "@/lib/format";
import { sharedBorrows } from "@/lib/share";
import { cn } from "@/lib/utils";

// Anyone with the link can read it, so keep it out of search engines and other sites' logs.
export const metadata: Metadata = { title: "Borrows", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Row = NonNullable<Awaited<ReturnType<typeof sharedBorrows>>>["rows"][number];

const SIZES = [10, 25, 50] as const;

/** A read-only page for the other person: what's between them and the owner, from their side. */
export default async function SharedBorrowsPage({ params, searchParams }: PageProps<"/share/[token]">) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  const shared = await sharedBorrows(db, token);
  if (!shared) notFound();
  const { owner, person, rows } = shared;
  const open = rows.filter((r) => !r.settled);
  const settled = rows.filter((r) => r.settled);
  // Positive amounts went from the owner to this person, so a positive total is what they owe.
  const net = open.reduce((s, r) => s + r.amount, 0);

  // Rows per page from ?show= (10, 25, 50 or all); each list pages on its own: ?page= for open, ?old= for settled.
  const show = query.show === "all" ? "all" : (SIZES.find((n) => String(n) === query.show) ?? SIZES[0]);
  const size = show === "all" ? Infinity : show;
  const href = (patch: Record<string, string | number | null>) => {
    const next = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    for (const [k, v] of Object.entries(patch)) {
      // Defaults stay out of the URL: page 1, and the first size.
      if (v === null || (k === "show" ? v === SIZES[0] : Number(v) <= 1)) next.delete(k);
      else next.set(k, String(v));
    }
    return `?${next}`;
  };
  const paged = (items: Row[], key: "page" | "old") => {
    const pages = Math.max(1, Math.ceil(items.length / size));
    const page = Math.min(Math.max(1, Number(query[key]) || 1), pages);
    const start = (page - 1) * (show === "all" ? 0 : size);
    const rows = show === "all" ? items : items.slice(start, start + size);
    return (
      <>
        {list(rows)}
        {pages > 1 && (
          <nav aria-label={key === "page" ? "Pages of open rows" : "Pages of settled rows"} className="mt-2 flex items-center justify-between gap-3">
            <PageLink href={href({ [key]: page - 1 })} disabled={page === 1}>
              <CaretLeftIcon weight="fill" aria-hidden className="size-4" />
              Newer
            </PageLink>
            <span className="text-sm text-muted-foreground">
              {start + 1}–{start + rows.length} of {items.length}
            </span>
            <PageLink href={href({ [key]: page + 1 })} disabled={page === pages}>
              Older
              <CaretRightIcon weight="fill" aria-hidden className="size-4" />
            </PageLink>
          </nav>
        )}
      </>
    );
  };

  const list = (items: Row[]) => (
    <ul className="rounded-panel bg-panel">
      {items.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-4 border-t border-divider px-4 py-3 first:border-t-0">
          <span className="flex min-w-0 items-center gap-3">
            {/* From the reader's side, like the owner's Borrows: apricot ↗ money they gave, mint ↙ money they got. */}
            <span
              aria-hidden
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-foreground",
                r.amount < 0 ? "bg-(--hue-apricot)" : "bg-(--hue-mint)",
                r.settled && "opacity-50",
              )}
            >
              {r.amount < 0 ? <ArrowUpRightIcon weight="fill" className="size-4" /> : <ArrowDownLeftIcon weight="fill" className="size-4" />}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[0.9375rem]">{r.item}</span>
              <span className="block text-xs text-muted-foreground">
                {formatDate(r.date)} · {r.amount > 0 ? `${owner} to you` : `You to ${owner}`}
              </span>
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
        {open.length ? paged(open, "page") : <p className="rounded-panel bg-panel p-4 text-sm text-muted-foreground">Nothing open right now.</p>}
        {settled.length > 0 && (
          <details className="mt-6" open={typeof query.old === "string"}>
            <summary className="mb-2 cursor-pointer text-sm font-semibold">Settled · {settled.length}</summary>
            {paged(settled, "old")}
          </details>
        )}
        {rows.length > SIZES[0] && (
          <nav aria-label="Rows per page" className="mt-6 flex flex-wrap items-center gap-1 text-sm">
            <span className="mr-1 text-muted-foreground">Show</span>
            {[...SIZES, "all" as const].map((n) => (
              <Link
                key={n}
                href={href({ show: n, page: null, old: null })}
                aria-current={n === show ? "page" : undefined}
                className={cn("flex h-11 min-w-11 items-center justify-center rounded-button px-3", n === show ? "bg-foreground text-window" : "hover:bg-accent")}
              >
                {n === "all" ? "All" : n}
              </Link>
            ))}
          </nav>
        )}
        <p className="mt-6 text-xs text-muted-foreground">
          Shared by {owner} for {person}. Read-only; it updates when {owner} records something.
        </p>
      </main>
    </div>
  );
}
