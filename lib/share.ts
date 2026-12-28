import "server-only";
import { eq } from "drizzle-orm";
import { scopedTo, SELF } from "./dal";
import type { Db } from "./db";
import { borrowShares, users } from "./db/schema";

/** What a share link shows: the owner's name, the person, and every borrow row between them. Null for an unknown link. */
export async function sharedBorrows(db: Db, token: string) {
  if (!/^[\w-]{32}$/.test(token)) return null;
  const [share] = await db
    .select({ userId: borrowShares.userId, person: borrowShares.person, name: users.name, username: users.username })
    .from(borrowShares)
    .innerJoin(users, eq(users.id, borrowShares.userId))
    .where(eq(borrowShares.token, token));
  if (!share) return null;
  const rows = (await scopedTo(db, share.userId).borrows()).filter(
    (b) => (b.lender === SELF && b.lendee === share.person) || (b.lendee === SELF && b.lender === share.person),
  );
  return {
    owner: share.name || share.username,
    person: share.person,
    rows: rows.map(({ id, item, amount, date, settled }) => ({ id, item, amount, date, settled })),
  };
}
