"use client";

import { useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListPager } from "@/components/ui/list-pager";
import { PropertyFilters } from "@/components/domain/properties/property-filters";
import { PropertyGrid } from "@/components/domain/properties/property-grid";
import type { BuyerCounts } from "@/components/domain/properties/buyer-count";
import { PropertyListTable } from "@/components/domain/properties/property-list-table";
import { PropertyListTabs } from "@/components/domain/properties/property-list-tabs";
import { PropertiesSummary } from "@/components/domain/properties/properties-summary";
import { ViewSwitch } from "@/components/domain/properties/view-switch";
import type { Area } from "@/domain/areas/types";
import type { ActiveBroker } from "@/domain/members/types";
import { isFilteredList, type PropertyListFilters, type PropertyView } from "@/domain/properties/list-filters";
import type { PropertyListCounts, PropertyListRow } from "@/domain/properties/types";
import type { Settlement } from "@/domain/settlements/types";
import type { PageInfo } from "@/lib/pagination";
import { cn } from "@/lib/utils";

type PropertiesPageClientProps = {
  rows: PropertyListRow[];
  pageInfo: PageInfo;
  counts: PropertyListCounts;
  /** New-match counts by property id, streamed; null in the tabs that show none. */
  buyers: BuyerCounts | null;
  filters: PropertyListFilters;
  brokers: ActiveBroker[];
  settlement: Settlement | null;
  areas: Pick<Area, "id" | "name">[];
};

export function PropertiesPageClient({ rows, pageInfo, counts, buyers, filters, brokers, settlement, areas }: PropertiesPageClientProps) {
  const t = useTranslations("PropertiesPage");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  /** Sets or clears URL filters and goes back to page 1. */
  function updateParams(changes: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    params.delete("page");
    const query = params.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname));
  }

  /** The list or the grid over the same rows; the page stays (AC-7). */
  function setView(view: PropertyView) {
    const params = new URLSearchParams(searchParams.toString());
    if (view === "grid") params.set("view", "grid");
    else params.delete("view");
    const query = params.toString();
    startTransition(() => router.push(query ? `${pathname}?${query}` : pathname));
  }

  const view = filters.view ?? "list";
  const brokerNames = new Map(brokers.map((broker) => [broker.id, broker.display_name]));

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-title text-ink">{t("title")}</h1>
          <PropertiesSummary counts={counts} />
        </div>
        {/* The view's one main action (properties-list.png). */}
        <Button emphasis="action" nativeButton={false} render={<Link href="/properties/new" />}>
          <Plus className="size-4" aria-hidden />
          {t("newProperty")}
        </Button>
      </div>

      {/* One card: tabs, filters, the table, the pager in its footer. */}
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        <PropertyListTabs active={filters.status} counts={counts} />
        <PropertyFilters
          filters={filters}
          brokers={brokers}
          settlement={settlement}
          areas={areas}
          onChange={updateParams}
          trailing={<ViewSwitch view={view} onChange={setView} />}
        />
        <div className={cn("transition-opacity", pending && "opacity-60")} aria-busy={pending}>
          {view === "grid" ? (
            <PropertyGrid rows={rows} buyers={buyers} filtered={isFilteredList(filters)} />
          ) : (
            <PropertyListTable rows={rows} buyers={buyers} brokerNames={brokerNames} filtered={isFilteredList(filters)} />
          )}
        </div>
        <div className="border-t border-border px-4 sm:px-5">
          <ListPager page={pageInfo.page} pageSize={pageInfo.pageSize} total={pageInfo.total} />
        </div>
      </div>
    </>
  );
}
