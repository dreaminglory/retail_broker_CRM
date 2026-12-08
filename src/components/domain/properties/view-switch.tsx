"use client";

import { useTranslations } from "next-intl";
import { LayoutGrid, List } from "lucide-react";
import type { PropertyView } from "@/domain/properties/list-filters";
import { cn } from "@/lib/utils";

const VIEWS: { value: PropertyView; icon: typeof List }[] = [
  { value: "list", icon: List },
  { value: "grid", icon: LayoutGrid },
];

/** The list/grid switch at the right of the filter row (properties-grid.png). */
export function ViewSwitch({ view, onChange }: { view: PropertyView; onChange: (view: PropertyView) => void }) {
  const t = useTranslations("PropertiesPage.view");
  return (
    <div role="group" aria-label={t("label")} className="inline-flex shrink-0 overflow-hidden rounded-md border border-border">
      {VIEWS.map(({ value, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          aria-label={t(value)}
          title={t(value)}
          onClick={() => onChange(value)}
          className={cn(
            "flex size-9 items-center justify-center text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
            view === value && "bg-accent text-primary",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}
