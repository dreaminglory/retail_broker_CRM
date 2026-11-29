"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { hrefWithParam } from "@/lib/url-state";
import type { TodayScreenData } from "@/app/(dashboard)/today/today-data";

const MAX_DOTS = 3;

/** A `YYYY-MM-DD` agency date as a Date to format in UTC, so no timezone moves it. */
export const dayKeyToDate = (key: string) => new Date(`${key}T12:00:00Z`);

/**
 * Seven days from today with dots for their pending tasks (spec work-views rule 9, `today.png`).
 * Days and arrows link to `?day=`; today drops it. Scrolls sideways on a phone, today first.
 */
export function WeekStrip({ week }: { week: TodayScreenData["week"] }) {
  const t = useTranslations("Today.week");
  const format = useFormatter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const hrefFor = (day: string) => hrefWithParam(pathname, search, "day", day === week.today ? null : day);

  // On a phone the strip starts at today; a later picked day is scrolled into view, sideways only.
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const picked = list?.querySelector<HTMLElement>('[aria-current="date"]');
    if (!list || !picked) return;
    if (picked.offsetLeft + picked.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = picked.offsetLeft + picked.offsetWidth - list.clientWidth;
    }
  }, [week.selected]);

  const arrow = "flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <nav aria-label={t("label")} className="flex items-center gap-1 rounded-lg border border-border bg-surface p-2">
      {week.prev ? (
        <Link href={hrefFor(week.prev)} aria-label={t("prev")} className={arrow}>
          <ChevronLeft className="size-4" />
        </Link>
      ) : (
        <span aria-hidden className="size-8 shrink-0" />
      )}

      <ol ref={listRef} className="no-scrollbar relative flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {week.days.map(({ date, count }) => {
          const asDate = dayKeyToDate(date);
          const selected = date === week.selected;
          const full = format.dateTime(asDate, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
          return (
            <li key={date} className="min-w-14 flex-1">
              <Link
                href={hrefFor(date)}
                aria-current={selected ? "date" : undefined}
                aria-label={t("dayLabel", { date: full, count })}
                className={cn(
                  "flex h-full flex-col items-center gap-0.5 rounded-md border px-1 py-2 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected ? "border-primary bg-accent text-primary" : "border-transparent text-ink hover:bg-muted"
                )}
              >
                <span className={cn("text-small capitalize", selected ? "text-primary" : "text-muted-foreground")}>
                  {date === week.today ? t("today") : format.dateTime(asDate, { weekday: "short", timeZone: "UTC" })}
                </span>
                <span className="text-section tabular-nums">{format.dateTime(asDate, { day: "numeric", timeZone: "UTC" })}</span>
                <span aria-hidden className="flex h-3 items-center gap-0.5">
                  {count > MAX_DOTS ? (
                    <span className="text-small font-semibold tabular-nums">{count}</span>
                  ) : (
                    Array.from({ length: count }, (_, i) => (
                      <span key={i} data-dot className={cn("size-1.5 rounded-full", selected ? "bg-primary" : "bg-muted-foreground/60")} />
                    ))
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      <Link href={hrefFor(week.next)} aria-label={t("next")} className={arrow}>
        <ChevronRight className="size-4" />
      </Link>
    </nav>
  );
}
