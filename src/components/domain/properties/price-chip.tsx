"use client";

import { useFormatter, useTranslations } from "next-intl";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useRelativeTime } from "@/lib/i18n/use-relative-time";
import { cn } from "@/lib/utils";

/**
 * The latest price change of a listing in the last 30 days (spec app-polish rule 6): a green
 * down arrow for a drop, an amber up arrow for a rise, "€ 10 000 · преди 5 дни".
 */
export function PriceChip({ delta, changedAt }: { delta: number; changedAt: string }) {
  const t = useTranslations("PropertiesPage.priceChip");
  const format = useFormatter();
  const ago = useRelativeTime();
  const drop = delta < 0;
  const amount = format.number(Math.abs(delta), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const Arrow = drop ? ArrowDown : ArrowUp;
  return (
    <span
      className={cn(
        "mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-small tabular-nums",
        drop ? "bg-success-soft text-success" : "bg-warning-soft text-warning-ink"
      )}
    >
      <Arrow className="size-3" aria-hidden />
      <span className="sr-only">{drop ? t("dropped") : t("rose")}</span>
      {amount} · {ago(changedAt)}
    </span>
  );
}
