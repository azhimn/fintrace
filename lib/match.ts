// Matches typed or pasted names (a Fund, Budget or category) to the user's own rows. Never creates one.
import { parseAmount } from "./format";

export type Named = { id: string; names: string[] };
export type Match = { id: string; exact: boolean } | null;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Edit distance where swapping two neighbours counts as one ("Mael" is one off "Meal"), stopping early past `limit`. */
function distance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return limit + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/**
 * Exact (ignoring case and spacing) beats close: a name that starts with the text, or is one letter
 * off (two for longer names). A close match must be the only one, so "Ba" never guesses between Bank and Bakso.
 */
export function matchName(text: string, options: Named[]): Match {
  const t = norm(text);
  if (!t) return null;
  const exact = options.filter((o) => o.names.some((n) => norm(n) === t));
  if (exact.length) return exact.length === 1 ? { id: exact[0].id, exact: true } : null;
  if (t.length < 2) return null;
  const limit = t.length >= 6 ? 2 : 1;
  const close = options.filter((o) => o.names.some((n) => norm(n).startsWith(t) || distance(norm(n), t, limit) <= limit));
  return close.length === 1 ? { id: close[0].id, exact: false } : null;
}

export type PastedType = "expense" | "income" | "saving" | "transfer";
export type PastedRow = { type: PastedType; item: string; amount: string; category: string; budget: string; fund: string; toFund: string };

const SIGNS: Record<string, PastedType> = { "-": "expense", "+": "income", "~": "saving", "=": "transfer" };

/** Splits a leading type sign off text: "+5jt" gives income and "5jt". */
export function splitSign(text: string): [PastedType | null, string] {
  const type = SIGNS[text.trim()[0]];
  return type ? [type, text.trim().slice(1).trim()] : [null, text];
}

const isAmount = (text: string) => parseAmount(splitSign(text)[1]) !== null;
// Starts like a number, so a mistyped amount ("30.08k") still lands in Amount, where its hint shows.
const looksAmount = (text: string) => /^(rp\.?\s*)?\d/i.test(splitSign(text)[1].trim());

/**
 * One row per line, tab or ";" separated: item, amount, category, Budget, Fund (all but the first two
 * optional). A line with neither separator reads its last word as the amount: "Kopi susu 18rb", or
 * else its first: "15k mama lika". Columns may also lead with the amount: "15k; Mama Lika; Food".
 * A sign before the item or the amount sets the type: - expense, + income, ~ saving, = transfer;
 * none is expense. A transfer has no category, so its columns after the amount are the Funds:
 * "=Top up; 100k; Gopay" goes into Gopay, "=Top up; 100k; Jago; Gopay" goes from Jago into Gopay.
 */
export function parsePaste(text: string): PastedRow[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [lineType, rest] = splitSign(line);
      let cells = rest.includes("\t") ? rest.split("\t") : rest.includes(";") ? rest.split(";") : null;
      if (!cells) {
        const last = rest.lastIndexOf(" ");
        const first = rest.indexOf(" ");
        cells =
          last < 0
            ? [rest]
            : isAmount(rest.slice(last + 1)) || !looksAmount(rest.slice(0, first))
              ? [rest.slice(0, last), rest.slice(last + 1)]
              : [rest.slice(0, first), rest.slice(first + 1)];
      }
      // Amount first: "15k; Mama Lika" reads the same as "Mama Lika; 15k".
      if (looksAmount(cells[0]) && !looksAmount(cells[1] ?? "")) [cells[0], cells[1]] = [cells[1] ?? "", cells[0]];
      const [item = "", rawAmount = "", third = "", fourth = "", fifth = ""] = cells.map((c) => c.trim());
      const [amountType, amount] = splitSign(rawAmount);
      const type = lineType ?? amountType ?? "expense";
      if (type === "transfer")
        return { type, item, amount, category: "", budget: "", fund: fourth ? third : "", toFund: fourth || third };
      return { type, item, amount, category: third, budget: fourth, fund: fifth, toFund: "" };
    });
}
