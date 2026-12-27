import "server-only";
import { and, eq } from "drizzle-orm";
import { localNow } from "./calendar";
import { scopedTo } from "./dal";
import type { Db } from "./db";
import { pushSubscriptions, settings } from "./db/schema";
import { remindersFor } from "./reminder-facts";

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
/** Sends one push; resolves with nothing, or rejects with web-push's error (statusCode on it). */
export type Send = (subscription: Subscription, payload: string) => Promise<unknown>;

/**
 * Runs hourly. Pushes each user whose local hour is their reminder hour, at most once a local day,
 * and only when something is due. Devices the push service says are gone (404, 410) are removed.
 */
export async function sendDueReminders(db: Db, send: Send, now = new Date()) {
  const subs = await db.select().from(pushSubscriptions);
  const users = [...new Set(subs.map((s) => s.userId))];
  let sent = 0;
  for (const userId of users) {
    const [s] = await db.select().from(settings).where(eq(settings.userId, userId));
    const { date, hour } = localNow(s?.timeZone ?? "Asia/Jakarta", now);
    if (hour !== (s?.remindHour ?? 20) || s?.remindedOn === date) continue;
    const due = await remindersFor(scopedTo(db, userId), now);
    if (!due.length) continue;
    const payload = JSON.stringify({ title: "fintrace", body: due.map((r) => r.text).join("\n"), url: due[0].href });
    for (const sub of subs.filter((x) => x.userId === userId)) {
      try {
        await send({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload);
        sent++;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410)
          await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.id, sub.id), eq(pushSubscriptions.userId, userId)));
        else console.error("Reminder push failed", status ?? error);
      }
    }
    await db.insert(settings).values({ userId, remindedOn: date }).onConflictDoUpdate({ target: settings.userId, set: { remindedOn: date } });
  }
  return { users: users.length, sent };
}
