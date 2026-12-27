import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import { db } from "@/lib/db";
import { sendDueReminders } from "@/lib/push";

// Called every hour by a timer on the server: POST with `Authorization: Bearer $REMINDERS_SECRET`.
export async function POST(request: Request) {
  const secret = process.env.REMINDERS_SECRET;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!secret || !publicKey || !privateKey || !subject) return Response.json({ error: "Reminders aren't set up" }, { status: 503 });

  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "Not allowed" }, { status: 401 });

  webpush.setVapidDetails(subject, publicKey, privateKey);
  return Response.json(await sendDueReminders(db, (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 6 * 3600 })));
}
