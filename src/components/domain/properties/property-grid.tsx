"use client";

import { useTranslations } from "next-intl";
import type { PropertyListRow } from "@/domain/properties/types";
import type { BuyerCounts } from "./buyer-count";
import { PropertyCard } from "./property-card";

type PropertyGridProps = {
  rows: PropertyListRow[];
  buyers: BuyerCounts | null;
  filtered: boolean;
};

/** The grid view of `/properties`: the list's rows, order and page as cards (FR-PRP-15). */
export function PropertyGrid({ rows, buyers, filtered }: PropertyGridProps) {
  const t = useTranslations("PropertiesPage");

  if (rows.length === 0) {
    return <p className="p-8 text-center text-body text-muted-foreground">{filtered ? t("noMatches") : t("empty")}</p>;
  }

  return (
    <ul className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
      {rows.map((row) => (
        <PropertyCard key={row.id} row={row} buyers={buyers} />
      ))}
    </ul>
  );
}
