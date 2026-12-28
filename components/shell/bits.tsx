import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { formatMoney } from "@/lib/format";
import { ICONS, type IconKey } from "@/lib/icons";
import { cn } from "@/lib/utils";

export const Money = ({ value, signed, className }: { value: number; signed?: boolean; className?: string }) => (
  <span className={cn("figure", value < 0 && "text-destructive", className)}>
    {signed && value > 0 ? "+" : ""}
    {formatMoney(value)}
  </span>
);

export function Section({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("mt-[22px]", className)}>
      {/* 8px under a heading; 12px when it carries a button, so the button doesn't crowd the panel. */}
      <div className={cn("mb-2 flex min-h-6 items-end justify-between gap-3", action && "mb-3")}>
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-panel bg-panel px-4 py-4 text-[0.9375rem] text-muted-foreground">{children}</div>;
}

export const HueDot = ({ hue }: { hue: string }) => (
  <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: hue }} />
);

/** A Fund, Budget or category's icon on its pastel. */
export function IconBadge({ icon, hue, className }: { icon: IconKey; hue: string; className?: string }) {
  const Icon = ICONS[icon];
  return (
    <span aria-hidden className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-foreground transition-[background-color] duration-300 motion-reduce:transition-none", className)} style={{ background: hue }}>
      <Icon weight="fill" className="size-[55%]" />
    </span>
  );
}

/**
 * A hidden list of how one Fund or Budget splits across the others, from pairBalances. Opens like
 * the other disclosures; a negative share is red and named in the summary so it stands out shut.
 */
export function Breakdown({
  label,
  rows,
  className,
  children,
}: {
  label: string;
  rows: { name: string; amount: number }[];
  className?: string;
  /** Shown under the rows, like the Combine control on a split Budget. */
  children?: React.ReactNode;
}) {
  if (!rows.length) return null;
  const negative = rows.some((r) => r.amount < 0);
  return (
    <details className={cn("disclosure group", className)}>
      <summary className="-ml-2 flex h-9 w-fit cursor-pointer list-none items-center gap-1.5 rounded-button px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground [&::-webkit-details-marker]:hidden">
        {label}
        {negative && <span className="text-destructive">· split</span>}
        <CaretDownIcon weight="fill" aria-hidden className="size-3 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-open:rotate-180" />
      </summary>
      <ul className="mt-1 mb-1 overflow-hidden rounded-field bg-field text-sm">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center justify-between gap-3 border-t border-divider px-3 py-1.5 first:border-t-0">
            <span className="min-w-0 truncate">{r.name}</span>
            <Money value={r.amount} />
          </li>
        ))}
      </ul>
      {children}
    </details>
  );
}

/** pairBalances as Breakdown rows for one Fund (side 0) or one Budget (side 1), largest first, zeros left out. */
export function breakdownOf(pairs: Map<string, number>, side: 0 | 1, id: string, names: Map<string, string>) {
  return [...pairs]
    .filter(([key, amount]) => amount && key.split("|")[side] === id)
    .map(([key, amount]) => ({ name: names.get(key.split("|")[1 - side]) ?? "Unallocated", amount }))
    .sort((a, b) => b.amount - a.amount);
}

/** Newer or Older: a quiet link, or a dimmed placeholder at either end. */
export function PageLink({ href, disabled, children }: { href: string; disabled: boolean; children: React.ReactNode }) {
  const cls = "flex h-11 items-center gap-1.5 rounded-button px-3 text-[0.9375rem]";
  return disabled ? (
    <span aria-disabled className={cn(cls, "text-muted-foreground opacity-50")}>
      {children}
    </span>
  ) : (
    <Link href={href} className={cn(cls, "hover:bg-accent")}>
      {children}
    </Link>
  );
}
