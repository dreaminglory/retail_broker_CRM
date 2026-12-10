import { getLocale, getTranslations } from "next-intl/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { FreshNowProvider } from "@/lib/i18n/fresh-now-provider";
import { getCurrentMembership } from "@/lib/membership";
import { PAGE_SIZE, loadPage, parsePage } from "@/lib/pagination";
import { getAgencySettings } from "@/domain/agencies/settings";
import { AreaService } from "@/domain/areas/service";
import { MatchingService } from "@/domain/matching/service";
import { MemberRepository } from "@/domain/members/repository";
import { parsePropertyListFilters } from "@/domain/properties/list-filters";
import { PropertyService } from "@/domain/properties/service";
import { SettlementService } from "@/domain/settlements/service";
import type { Locale } from "@/i18n/config";
import { PropertiesPageClient } from "./properties-page-client";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("properties") };
}

type SearchParams = Record<string, string | string[] | undefined>;

export default async function PropertiesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const membership = await getCurrentMembership();
  if (!membership) {
    const tErrors = await getTranslations("errors");
    return <p className="text-sm text-muted-foreground">{tErrors("noMembership")}</p>;
  }
  const params = await searchParams;
  const filters = parsePropertyListFilters(params);
  const page = parsePage(params.page);
  const supabase = await createSupabaseServer();
  const locale = (await getLocale()) as Locale;
  const { agencyId } = membership;

  const settings = await getAgencySettings(agencyId);
  const properties = new PropertyService(supabase);
  const [paged, counts, brokers, settlement, areas] = await Promise.all([
    loadPage(page, PAGE_SIZE, (offset, limit) => properties.listPage(agencyId, filters, locale, { offset, limit, timezone: settings.timezone })),
    properties.listCounts(),
    new MemberRepository(supabase).getActiveBrokers(agencyId),
    filters.settlementId ? new SettlementService(supabase).getById(filters.settlementId, locale) : null,
    filters.settlementId ? new AreaService(supabase).listForSettlement(agencyId, filters.settlementId) : [],
  ]);
  // One match_counts call for the page, not awaited: the list renders and the column streams in
  // (~1 s at 2,000 deals). A failure shows "—" instead of failing the page. Сключени and Архив
  // show no count (spec app-polish rule 7).
  const buyers =
    filters.status === "active" || filters.status === "reserved"
      ? new MatchingService(supabase).countsForProperties(paged.rows.map((row) => row.id)).catch((error: unknown) => {
          console.error("Failed to count buyers:", error);
          return null;
        })
      : null;

  return (
    <FreshNowProvider now={new Date().toISOString()}>
      <div className="mx-auto max-w-6xl">
        <PropertiesPageClient
          rows={paged.rows}
          pageInfo={paged.info}
          counts={counts}
          buyers={buyers}
          filters={filters}
          brokers={brokers}
          settlement={settlement}
          areas={areas.map(({ id, name }) => ({ id, name }))}
        />
      </div>
    </FreshNowProvider>
  );
}
