"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useFormatter } from "next-intl";
import { cn } from "@/lib/utils";

export type CountTab = {
  /** The URL value; null is the default tab, with the param removed. */
  value: string | null;
  label: string;
  count: number;
};

/**
 * List tabs with counts above a filter row (contacts.png, properties-list.png). A tab sets one URL
 * param, keeps the others and goes back to page 1. A tab with 0 is shown, disabled, unless it is
 * the current one.
 */
export function CountTabs({
  label,
  param,
  tabs,
  active,
}: {
  /** The nav's accessible name. */
  label: string;
  param: string;
  tabs: CountTab[];
  active: string | null;
}) {
  const format = useFormatter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function href(value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value === null) params.delete(param);
    else params.set(param, value);
    params.delete("page");
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  return (
    <nav aria-label={label} className="flex gap-5 overflow-x-auto border-b border-border px-4 pt-3 [scrollbar-width:none] sm:px-5">
      {tabs.map((tab) => {
        const current = active === tab.value;
        const key = tab.value ?? "default";
        const content = (
          <>
            {tab.label}
            <span className={cn("ml-1.5 tabular-nums", current ? "text-ink" : "text-muted-foreground")}>{format.number(tab.count)}</span>
          </>
        );
        const className = cn(
          "-mb-px shrink-0 border-b-2 pb-2.5 text-body transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          current ? "border-primary font-semibold text-ink" : "border-transparent text-muted-foreground hover:text-ink"
        );
        if (tab.count === 0 && !current) {
          return (
            <span key={key} aria-disabled="true" className={cn(className, "cursor-not-allowed opacity-50 hover:text-muted-foreground")}>
              {content}
            </span>
          );
        }
        return (
          <Link key={key} href={href(tab.value)} aria-current={current ? "page" : undefined} className={className}>
            {content}
          </Link>
        );
      })}
    </nav>
  );
}
