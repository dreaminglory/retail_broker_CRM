"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

export type DealView = "list" | "board";

/** The List / Board switch at the right of the Сделки filter row (`?view=board`). */
export function ViewSwitch({ view, onChange }: { view: DealView; onChange: (view: DealView) => void }) {
  const t = useTranslations("Board.view");
  return (
    <div role="group" aria-label={t("label")} className="ml-auto inline-flex h-9 rounded-full border border-border bg-surface p-0.5">
      {(["list", "board"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => view !== value && onChange(value)}
          className={cn(
            "rounded-full px-3 text-small font-medium transition-colors",
            view === value ? "bg-accent text-primary" : "text-muted-foreground hover:text-ink"
          )}
        >
          {t(value)}
        </button>
      ))}
    </div>
  );
}
