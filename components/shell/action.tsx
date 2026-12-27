"use client";

import { CaretDownIcon, DotsThreeIcon } from "@phosphor-icons/react";
import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import { Switch } from "@base-ui/react/switch";
import { useState, useSyncExternalStore, useTransition } from "react";
import { toasts } from "@/components/record/toast";
import { cn } from "@/lib/utils";

export const fieldClass =
  "h-11 w-full min-w-0 rounded-field bg-field px-3 text-base transition-shadow outline-none focus-visible:shadow-[0_0_0_2px_var(--secondary)] aria-invalid:shadow-[0_0_0_2px_var(--destructive)] disabled:cursor-not-allowed disabled:opacity-50";
export const labelClass = "flex flex-col gap-2 text-[0.8125rem] font-medium text-muted-foreground";

/**
 * Runs a Server Action that answers with an error message (or false), or null (or true) when it
 * worked. Shows a toast on success and keeps the error for an inline alert.
 */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<string | boolean | null>, done?: string, onDone?: () => void) =>
    startTransition(async () => {
      try {
        const result = await action();
        const message = result === false ? "That didn't work. Reload and try again." : typeof result === "string" ? result : null;
        setError(message);
        if (message) return;
        if (done) toasts.add({ title: done, timeout: 4000 });
        onDone?.();
      } catch {
        setError("You're offline. Try again once you're back online.");
      }
    });
  const alert = error && (
    <p role="alert" className="rounded-panel bg-destructive-soft/50 px-4 py-3 text-sm text-destructive">
      {error}
    </p>
  );
  return { run, pending, alert, error, setError };
}

export type MenuAction = { label: string; onClick: () => void; destructive?: boolean };

/** The ⋯ menu at the end of a row. Bold, not fill: Phosphor's fill dots sit inside a box. */
const menuItem = "flex h-11 cursor-pointer items-center rounded-field px-3 text-[0.9375rem] outline-none select-none transition-colors data-highlighted:bg-field";
// Grows from the ⋯ button and fades, like Tip; reduced motion just shows and hides it.
export const menuPopup =
  "min-w-44 origin-(--transform-origin) rounded-panel bg-panel p-1 shadow-[0_8px_24px_-8px_rgb(61_56_50/0.3)] outline-none transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none";

export function RowMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-button text-quiet-control transition-colors hover:bg-accent hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground"
      >
        <DotsThreeIcon weight="bold" className="size-5" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} className="z-50">
          <Menu.Popup className={menuPopup}>
            {actions.map((a) => (
              <Menu.Item key={a.label} onClick={a.onClick} className={cn(menuItem, a.destructive && "text-destructive")}>
                {a.label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** A field-styled dropdown of fixed choices. Its list is the ⋯ menu's, since native options can't take a pointer cursor. */
export function Choice<K extends string>({
  label,
  value,
  items,
  onChange,
  className,
}: {
  label: string;
  value: K;
  items: Record<K, string>;
  onChange: (value: K) => void;
  className?: string;
}) {
  return (
    <Select.Root items={items} value={value} onValueChange={(v) => v && onChange(v)}>
      <Select.Trigger aria-label={label} className={cn(fieldClass, "flex cursor-pointer items-center justify-between gap-2 text-left", className)}>
        <Select.Value />
        <Select.Icon>
          <CaretDownIcon weight="fill" className="size-4 text-quiet-control" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner alignItemWithTrigger={false} align="start" sideOffset={4} className="z-50">
          <Select.Popup className={cn(menuPopup, "min-w-(--anchor-width)")}>
            <Select.List>
              {(Object.entries(items) as [K, string][]).map(([k, text]) => (
                <Select.Item key={k} value={k} className={cn(menuItem, "data-selected:font-semibold")}>
                  <Select.ItemText>{text}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

const noSubscribe = () => () => {};
/** Whether mod means Cmd here. False while rendering on the server. */
export const useIsMac = () =>
  useSyncExternalStore(noSubscribe, () => /Mac|iPhone|iPad/.test(navigator.userAgent), () => false);

/**
 * An on/off setting: the label on the left, a switch on the right, the whole 44px row clickable.
 * Off is a Track groove; on slides the thumb right and fills the groove Kraft, the secondary
 * colour. The thumb stays white either way.
 */
export function SwitchRow({
  checked,
  disabled,
  onChange,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[0.9375rem] has-disabled:cursor-default has-disabled:opacity-50">
      {children}
      <Switch.Root
        checked={checked}
        disabled={disabled}
        onCheckedChange={(on) => onChange(on)}
        className="relative h-7 w-12 shrink-0 rounded-full bg-track p-0.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary data-checked:bg-kraft"
      >
        <Switch.Thumb className="block size-6 rounded-full bg-field transition-[translate,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] data-checked:translate-x-5" />
      </Switch.Root>
    </label>
  );
}

/**
 * The selection pill of a segmented control: one Kraft fill that slides to the chosen segment.
 * Put it first inside the control's `relative` track (4px padding, 4px gaps) and make each segment
 * `relative` so it paints above. `index` null hides it (nothing chosen).
 */
export function SlidingPill({ count, index }: { count: number; index: number | null }) {
  return (
    <span
      aria-hidden
      style={{
        width: `calc((100% - 0.5rem - ${count - 1} * 0.25rem) / ${count})`,
        transform: `translateX(calc(${index ?? 0} * (100% + 0.25rem)))`,
      }}
      className={cn(
        "absolute inset-y-1 left-1 rounded-field bg-kraft transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        index === null && "opacity-0",
      )}
    />
  );
}
