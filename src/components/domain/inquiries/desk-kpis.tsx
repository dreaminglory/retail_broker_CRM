"use client";

import { useFormatter, useTranslations } from "next-intl";
import { durationParts, type DeskKpis as DeskKpiFigures } from "@/domain/inquiries/desk-kpis";
import type { LeadSource } from "@/domain/lead-sources/types";
import { cn } from "@/lib/utils";

/** "14 мин", "1 ч 12 мин", "2 дни" (spec work-views rule 6). */
export function useDuration() {
  const format = useFormatter();
  const unit = (value: number, name: "minute" | "hour" | "day") =>
    format.number(value, { style: "unit", unit: name, unitDisplay: name === "day" ? "long" : "short" });

  return (minutes: number) => {
    const parts = durationParts(minutes);
    if ("days" in parts) return unit(parts.days, "day");
    if ("hours" in parts) return parts.minutes ? `${unit(parts.hours, "hour")} ${unit(parts.minutes, "minute")}` : unit(parts.hours, "hour");
    return unit(parts.minutes, "minute");
  };
}

/**
 * The inquiry desk's four tiles (inquiries.png, FR-INQ-18, FR-INQ-19): agency-wide, above the
 * list and the panel on every status filter (rule 4); two by two below 1024 px.
 */
export function DeskKpis({
  kpis,
  targetMinutes,
  leadSources,
}: {
  kpis: DeskKpiFigures;
  /** The "Unassigned inquiry" rule's threshold (AD-070). */
  targetMinutes: number;
  leadSources: LeadSource[];
}) {
  const t = useTranslations("InquiriesPage.kpis");
  const format = useFormatter();
  const duration = useDuration();
  const waiter = kpis.longestWaiter;
  const waiterSource = waiter?.sourceId ? leadSources.find((source) => source.id === waiter.sourceId)?.name : null;

  return (
    <section aria-label={t("label")} className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" data-testid="desk-kpis">
      <Tile label={t("newToday")} value={format.number(kpis.newToday)} sub={t("newTodayOpen", { count: kpis.newTodayOpen })} />
      <Tile
        label={t("medianReply")}
        value={kpis.medianReplyMinutes == null ? "—" : duration(kpis.medianReplyMinutes)}
        sub={kpis.medianReplyMinutes == null ? t("noReplies") : (targetMinutes === 0 ? t("targetAtOnce") : t("target", { target: duration(targetMinutes) }))}
      />
      <Tile
        label={t("waiting")}
        value={format.number(kpis.waiting)}
        sub={waiter ? [waiter.caller ?? t("unknownCaller"), waiterSource].filter(Boolean).join(" · ") : t("nobodyWaiting")}
        alert={kpis.waiting > 0}
      />
      <Tile
        label={t("conversion")}
        value={kpis.conversionPercent == null ? "—" : format.number(kpis.conversionPercent / 100, { style: "percent" })}
        sub={t("last30Days")}
      />
    </section>
  );
}

function Tile({ label, value, sub, alert = false }: { label: string; value: string; sub: string; alert?: boolean }) {
  return (
    <div
      className={cn("min-w-0 rounded-lg border px-4 py-3 lg:px-5 lg:py-4", alert ? "border-danger/40 bg-danger-soft" : "border-border bg-surface")}
      data-testid="desk-kpi"
      data-alert={alert || undefined}
    >
      <p className="line-clamp-2 text-label uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-title text-ink">{value}</p>
      <p className={cn("mt-1 truncate text-small", alert ? "text-danger" : "text-muted-foreground")}>{sub}</p>
    </div>
  );
}
