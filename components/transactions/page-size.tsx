"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { setPageSize } from "@/app/(app)/actions";
import { Choice, useAction } from "@/components/shell/action";
import { PAGE_SIZES } from "@/lib/record";

const ITEMS = Object.fromEntries(PAGE_SIZES.map((n) => [String(n), `${n} per page`]));

/** How many records a page holds, saved for this user; a new size starts back at page 1. */
export function PageSize({ size }: { size: number }) {
  const { run, pending, alert } = useAction();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <div className="flex flex-col gap-2">
      <Choice
        label="Records per page"
        value={String(size)}
        items={ITEMS}
        className="w-40"
        onChange={(v) =>
          !pending &&
          run(
            () => setPageSize(Number(v)),
            undefined,
            () => {
              const next = new URLSearchParams(params);
              next.delete("page");
              router.replace(`${pathname}?${next}`);
            },
          )
        }
      />
      {alert}
    </div>
  );
}
