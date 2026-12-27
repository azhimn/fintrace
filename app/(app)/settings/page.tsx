import type { Metadata } from "next";
import { PayDayWindow, ShortcutEditor } from "@/components/settings/preferences";
import { ReminderSettings } from "@/components/settings/reminders";
import { ThemeChoice } from "@/components/theme";
import { AddressWindow, Band } from "@/components/shell/band";
import { Section } from "@/components/shell/bits";
import { getDal } from "@/lib/session";
import { DEFAULT_SHORTCUTS } from "@/lib/shortcuts";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const settings = await (await getDal()).settings();

  return (
    <>
      <Band>
        <h1 className="mt-3 text-[1.375rem] font-medium">Settings</h1>
        <AddressWindow label="Default pay day">
          <PayDayWindow payDay={settings?.defaultPayDay ?? 25} />
        </AddressWindow>
      </Band>

      <main className="mx-auto max-w-5xl px-5 lg:px-8">
        <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-2">
          <Section title="Theme">
            <ThemeChoice />
          </Section>
          <Section title="Reminders">
            <ReminderSettings
              saved={{
                remindNoRecordDays: settings?.remindNoRecordDays ?? 2,
                remindCountDays: settings?.remindCountDays ?? 7,
                remindHour: settings?.remindHour ?? 20,
                timeZone: settings?.timeZone ?? "Asia/Jakarta",
              }}
              // Read at request time, so the key can change in the deploy's env without a rebuild.
              publicKey={process.env.VAPID_PUBLIC_KEY ?? null}
            />
          </Section>
          <Section title="Keyboard shortcuts">
            <ShortcutEditor saved={{ ...DEFAULT_SHORTCUTS, ...settings?.shortcuts }} />
          </Section>
        </div>
      </main>
    </>
  );
}
