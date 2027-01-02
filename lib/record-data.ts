import "server-only";
import { SELF, type Dal } from "./dal";
import { borrowBalances } from "./finance";
import { envelopeHue } from "./hue";
import { DEFAULT_SHORTCUTS } from "./shortcuts";

/** What Quick Record needs to draw its choices, for the signed-in user. */
export async function recordData(dal: Dal) {
  const [accounts, envelopes, categories, subcategories, settings, usage, borrows] = await Promise.all([
    dal.accounts(),
    dal.envelopes(),
    dal.categories(),
    dal.subcategories(),
    dal.settings(),
    dal.accountUsage(),
    dal.borrows(),
  ]);
  return {
    accounts: accounts
      .filter((a) => !a.archived)
      .map(({ id, name, kind }) => ({ id, name, kind, sourceUses: usage.source[id] ?? 0, destUses: usage.dest[id] ?? 0 })),
    envelopes: envelopes.filter((e) => !e.archived).map((e) => ({ id: e.id, name: e.name, isSystem: e.isSystem, isSavings: e.isSavings, hue: envelopeHue(e) })),
    categories: categories
      .filter((c) => !c.archived)
      .map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        subs: subcategories
          .filter((s) => s.categoryId === c.id)
          .map((s) => ({ id: s.id, name: s.name, defaultClassification: s.defaultClassification, defaultEnvelopeId: s.defaultEnvelopeId })),
      })),
    shortcuts: { ...DEFAULT_SHORTCUTS, ...settings?.shortcuts },
    /** People who owe the user, for an expense they paid out of it. */
    owedBy: borrowBalances(borrows, SELF)
      .filter((p) => p.net > 0)
      .map(({ person, net }) => ({ person, net }))
      .sort((a, b) => a.person.localeCompare(b.person)),
  };
}

export type RecordData = Awaited<ReturnType<typeof recordData>>;
