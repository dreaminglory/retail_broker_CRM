"use client";

import { Suspense, use } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

/** New-match counts by property id; null when they failed to load. */
export type BuyerCounts = Promise<Record<string, number> | null>;

/**
 * The Купувачи cell (spec app-polish rule 7): "4 купувачи" to the property's matches section,
 * "няма" for 0, "—" when the counts didn't load. The page streams the counts (one match_counts
 * call, ~1 s at 2,000 deals), so the list shows first and this fills in.
 */
export function BuyerCount({ counts, propertyId, linked }: { counts: BuyerCounts; propertyId: string; linked: boolean }) {
  return (
    <Suspense fallback={<span aria-hidden className="inline-block h-3 w-16 animate-pulse rounded-sm bg-muted align-middle" />}>
      <BuyerCountValue counts={counts} propertyId={propertyId} linked={linked} />
    </Suspense>
  );
}

function BuyerCountValue({ counts, propertyId, linked }: { counts: BuyerCounts; propertyId: string; linked: boolean }) {
  const t = useTranslations("PropertiesPage");
  const n = use(counts)?.[propertyId];
  if (n === undefined) return <span className="text-muted-foreground">—</span>;
  if (n === 0) return <span className="text-muted-foreground">{t("noBuyers")}</span>;
  const label = t("buyers", { count: n });
  return linked ? (
    <Link href={`/properties/${propertyId}?tab=deals#property-matches`} className="whitespace-nowrap text-primary hover:underline">
      {label}
    </Link>
  ) : (
    <span className="whitespace-nowrap text-primary">{label}</span>
  );
}
