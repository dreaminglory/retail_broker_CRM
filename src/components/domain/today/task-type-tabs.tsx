"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { hrefWithParam } from "@/lib/url-state";
import { TASK_TYPE_TABS, type TaskTypeTab } from "@/app/(dashboard)/today/task-type-filter";

/**
 * Всички · Обаждания · Огледи · Последващи with counts (spec work-views rule 10, `today.png`).
 * Links to `?type=`, so the view is shareable; a tab with 0 shows disabled. Scrolls sideways
 * on a phone.
 */
export function TaskTypeTabs({ active, counts }: { active: TaskTypeTab; counts: Record<TaskTypeTab, number> }) {
  const t = useTranslations("Today.typeTabs");
  const pathname = usePathname();
  const search = useSearchParams().toString();

  return (
    <nav aria-label={t("label")} className="no-scrollbar max-w-full shrink-0 overflow-x-auto">
      <div className="inline-flex w-max rounded-lg border border-border bg-surface p-1 text-body">
        {TASK_TYPE_TABS.map((tab) => {
          const content = (
            <>
              <span>{t(tab)}</span>
              <span className={cn("ml-1.5 tabular-nums", tab === active ? "text-primary" : "text-muted-foreground")}>
                {counts[tab]}
              </span>
            </>
          );
          const base = "shrink-0 whitespace-nowrap rounded-md px-3 py-1.5";

          if (counts[tab] === 0 && tab !== active) {
            return (
              <span key={tab} aria-disabled="true" className={cn(base, "cursor-default text-muted-foreground/60")}>
                {content}
              </span>
            );
          }
          return (
            <Link
              key={tab}
              href={hrefWithParam(pathname, search, "type", tab === "all" ? null : tab)}
              aria-current={tab === active ? "page" : undefined}
              className={cn(
                base,
                "transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                tab === active ? "bg-accent font-semibold text-primary" : "text-muted-foreground hover:text-ink"
              )}
            >
              {content}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
