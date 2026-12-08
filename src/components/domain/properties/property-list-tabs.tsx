"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { PROPERTY_TABS, type PropertyTab } from "@/domain/properties/list-filters";
import type { PropertyListCounts } from "@/domain/properties/types";
import { cn } from "@/lib/utils";

/**
 * Активни · С капаро · Сключени · Архив (spec app-polish rule 5). A tab keeps the other filters
 * and goes back to page 1; one with 0 is shown, disabled. The counts are the agency's and follow
 * no filter.
 */
export function PropertyListTabs({ active, counts }: { active: PropertyTab; counts: PropertyListCounts }) {
  const t = useTranslations("PropertiesPage.tabs");
  const format = useFormatter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function href(tab: PropertyTab) {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "active") params.delete("status");
    else params.set("status", tab);
    params.delete("page");
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  return (
    <nav aria-label={t("label")} className="flex gap-5 overflow-x-auto border-b border-border px-4 pt-3 [scrollbar-width:none] sm:px-5">
      {PROPERTY_TABS.map((tab) => {
        const current = active === tab;
        const n = counts[tab];
        const label = (
          <>
            {t(tab)}
            <span className={cn("ml-1.5 tabular-nums", current ? "text-ink" : "text-muted-foreground")}>{format.number(n)}</span>
          </>
        );
        const className = cn(
          "-mb-px shrink-0 border-b-2 pb-2.5 text-body transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          current ? "border-primary font-semibold text-ink" : "border-transparent text-muted-foreground hover:text-ink"
        );
        if (n === 0 && !current) {
          return (
            <span key={tab} aria-disabled="true" className={cn(className, "cursor-not-allowed opacity-50 hover:text-muted-foreground")}>
              {label}
            </span>
          );
        }
        return (
          <Link key={tab} href={href(tab)} aria-current={current ? "page" : undefined} className={className}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
