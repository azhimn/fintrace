"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { deletePushSubscription, savePushSubscription, setReminders } from "@/app/(app)/actions";
import { fieldClass, labelClass, SwitchRow, useAction } from "@/components/shell/action";
import { Button } from "@/components/ui/button";

type Saved = { remindNoRecordDays: number; remindCountDays: number; remindHour: number; timeZone: string };

const RECORD_DAYS = Array.from({ length: 14 }, (_, i) => i + 1);
const COUNT_DAYS = [...RECORD_DAYS, 21, 30, 45, 60];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
// Browser facts that never change while the page is open; the server render has none.
const noSubscribe = () => () => {};
const useBrowser = <T,>(read: () => T, server: T) => useSyncExternalStore(noSubscribe, read, () => server);
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function pushSupport() {
  if ("serviceWorker" in navigator && "PushManager" in window) return "ok" as const;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  return ios && !window.matchMedia("(display-mode: standalone)").matches ? ("install" as const) : ("none" as const);
}

// The browser wants the VAPID public key as bytes; web-push prints it as base64url.
function keyBytes(base64url: string) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Reminder thresholds and time, and the switch that signs this device up for pushes. */
export function ReminderSettings({ saved, publicKey }: { saved: Saved; publicKey: string | null }) {
  const { run, pending, alert } = useAction();
  const save = (patch: Partial<Saved>, done?: string) => run(() => setReminders(patch), done);
  const zone = useBrowser<string | null>(deviceZone, null);

  return (
    <div className="flex flex-col gap-4 rounded-panel bg-panel p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          No records for
          <select
            value={saved.remindNoRecordDays}
            disabled={pending}
            onChange={(e) => save({ remindNoRecordDays: Number(e.target.value) })}
            className={fieldClass}
          >
            {RECORD_DAYS.map((n) => (
              <option key={n} value={n}>
                {days(n)}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Count Funds every
          <select value={saved.remindCountDays} disabled={pending} onChange={(e) => save({ remindCountDays: Number(e.target.value) })} className={fieldClass}>
            {COUNT_DAYS.map((n) => (
              <option key={n} value={n}>
                {days(n)}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Remind at
          <select value={saved.remindHour} disabled={pending} onChange={(e) => save({ remindHour: Number(e.target.value) })} className={fieldClass}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-sm text-muted-foreground">
        Times are in {saved.timeZone}.
        {zone && zone !== saved.timeZone && (
          <>
            {" "}
            <Button variant="link" disabled={pending} onClick={() => save({ timeZone: zone }, `Times are in ${zone}`)} className="h-auto p-0 text-sm">
              Use this device&apos;s time zone ({zone})
            </Button>
          </>
        )}
      </p>
      <PhoneReminders publicKey={publicKey} zone={zone} savedZone={saved.timeZone} />
      {alert}
    </div>
  );
}

function PhoneReminders({ publicKey, zone, savedZone }: { publicKey: string | null; zone: string | null; savedZone: string }) {
  const { run, pending, alert } = useAction();
  const support = useBrowser<"checking" | "ok" | "install" | "none">(pushSupport, "checking");
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (support !== "ok") return;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((sub) => setOn(!!sub));
  }, [support]);

  async function turnOn() {
    if ((await Notification.requestPermission()) !== "granted") return "Notifications are blocked for fintrace. Allow them in your browser or phone settings";
    let sub: PushSubscription;
    try {
      const reg = await navigator.serviceWorker.ready;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey!) });
    } catch {
      return "This device couldn't sign up for reminders. Try again, or check it allows notifications";
    }
    const error = await savePushSubscription(sub.toJSON());
    if (error) return error;
    // Reminders go out at this device's hour, so start from its zone.
    if (zone && zone !== savedZone) await setReminders({ timeZone: zone });
    setOn(true);
    return null;
  }

  async function turnOff() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) {
      await deletePushSubscription(sub.endpoint);
      await sub.unsubscribe();
    }
    setOn(false);
    return null;
  }

  if (!publicKey) return <p className="text-sm text-muted-foreground">Phone reminders aren&apos;t set up on this server yet. The Overview still shows them.</p>;
  if (support === "install")
    return (
      <p className="text-sm text-muted-foreground">
        For reminders on this iPhone, open fintrace in Safari, tap Share, then <span className="text-foreground">Add to Home Screen</span>. Open it from
        there and turn reminders on.
      </p>
    );
  if (support === "none") return <p className="text-sm text-muted-foreground">This browser can&apos;t show reminders.</p>;
  return (
    <div>
      <SwitchRow
        checked={on}
        disabled={pending || support === "checking"}
        onChange={(next) => run(next ? turnOn : turnOff, next ? "Reminders on for this device" : "Reminders off for this device")}
      >
        Remind me on this device
      </SwitchRow>
      <p className="text-sm text-muted-foreground">Turn it on for each phone or computer. You get at most one a day, only when something is due.</p>
      {alert}
    </div>
  );
}
