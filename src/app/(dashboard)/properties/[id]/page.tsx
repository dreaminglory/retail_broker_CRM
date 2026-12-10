import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, FileText } from "lucide-react";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getCurrentMembership } from "@/lib/membership";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { PropertyService } from "@/domain/properties/service";
import type { PropertyDetail } from "@/domain/properties/types";
import { propertyCode, propertyHeadline } from "@/components/domain/properties/property-labels";
import { ListingSection } from "@/components/domain/properties/listing-section";
import { ListingService } from "@/domain/listings/service";
import { PartySection } from "@/components/domain/properties/party-section";
import { PropertyActionsMenu } from "@/components/domain/properties/property-actions-menu";
import { CONFIG_ROLES, hasRole } from "@/lib/roles";
import { PropertyPartyService } from "@/domain/property-parties/service";
import { OpportunityPropertyService } from "@/domain/opportunity-properties/service";
import { PropertyOpportunities } from "@/components/domain/properties/property-opportunities";
import { ScheduleViewingDialog } from "@/components/domain/viewings/schedule-viewing-dialog";
import { ViewingService } from "@/domain/viewings/service";
import { chipByDeal, doneCount } from "@/domain/viewings/summary";
import { OfferService } from "@/domain/offers/service";
import { chipOfferByDeal } from "@/domain/offers/chain";
import { OffersReadonly } from "@/components/domain/offers/offers-readonly";
import { MandateService } from "@/domain/mandates/service";
import { mandatesByListing, openMandates } from "@/domain/mandates/summary";
import { MandateChips } from "@/components/domain/mandates/mandate-chip";
import { MandateSection } from "@/components/domain/mandates/mandate-section";
import { getAgencySettings } from "@/domain/agencies/settings";
import { agencyDateKey } from "@/lib/time/agency-day";
import { MemberRepository } from "@/domain/members/repository";
import type { Locale } from "@/i18n/config";
import { TimelineService } from "@/domain/timeline/service";
import { MatchingService } from "@/domain/matching/service";
import { OpportunityMatchesSection } from "@/components/domain/matching/opportunity-matches-section";
import { MATCH_PREVIEW_SIZE } from "@/components/domain/matching/match-list-controls";
import { PROPERTY_MATCH_KEYS, matchBaseParams, parseMatchView } from "@/components/domain/matching/match-params";
import { PropertyActivity } from "./property-activity";
import { DetailTabs } from "@/components/layout/detail-tabs";
import { PROPERTY_TABS } from "@/components/domain/properties/property-tabs";
import { parseChoice } from "@/lib/url-state";
import { FreshNowProvider } from "@/lib/i18n/fresh-now-provider";
import { RecordView } from "@/components/layout/record-view";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function loadProperty(id: string): Promise<PropertyDetail | null> {
  if (!UUID.test(id)) return null;
  const membership = await getCurrentMembership();
  if (!membership) return null;
  const supabase = await createSupabaseServer();
  const locale = (await getLocale()) as Locale;
  return new PropertyService(supabase).getDetail(id, membership.agencyId, locale);
}

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations("Metadata");
  const property = await loadProperty((await params).id);
  return { title: property ? t("property", { code: propertyCode(property) }) : t("properties") };
}

export default async function PropertyPage({ params, searchParams }: Props) {
  const property = await loadProperty((await params).id);
  if (!property) notFound();
  const query = await searchParams;

  const supabase = await createSupabaseServer();
  const membership = await getCurrentMembership();
  // Matching deals (spec: matching): an active property is matched in the same round as the rest;
  // the database returns nothing without an open listing, and the section needs one to show.
  const view = parseMatchView(query, PROPERTY_MATCH_KEYS);
  const tab = parseChoice(query.tab, PROPERTY_TABS, "overview");
  // Only the open tab's heavy parts load: matches for Buyers and deals, the timeline for History.
  // A tab switch changes `?tab=`, which brings the server content of the new tab.
  const showMatches = property.status === "active" && tab === "deals";
  const [listings, parties, opportunityLinks, brokers, timeline, matches, viewings, offers, settings, mandates] = await Promise.all([
    new ListingService(supabase).listForProperty(property.id, property.agency_id),
    new PropertyPartyService(supabase).listForProperty(property.id, property.agency_id),
    new OpportunityPropertyService(supabase).listForProperty(property.id, property.agency_id),
    new MemberRepository(supabase).getActiveBrokers(property.agency_id),
    tab === "history" ? new TimelineService(supabase).getPropertyTimeline(property.id, property.agency_id) : Promise.resolve([]),
    showMatches
      ? new MatchingService(supabase).forProperty(property.id, property.agency_id, {
          includeLinked: view.linked,
          page: view.all ? view.page : 1,
          pageSize: view.all ? undefined : MATCH_PREVIEW_SIZE,
        })
      : null,
    // One query: the overview's count and the Купувачи chips (property-deals).
    tab === "history" ? Promise.resolve([]) : new ViewingService(supabase).listForProperty(property.id, property.agency_id),
    // The Купувачи chips and the read-only Оферти section (property-deals, FR-OFF-05).
    tab === "deals" ? new OfferService(supabase).listForProperty(property.id, property.agency_id) : Promise.resolve([]),
    getAgencySettings(property.agency_id),
    // The header chip on every tab and the Договор section on the overview (property-deals, FR-MAN-04).
    new MandateService(supabase).listForProperty(property.id, property.agency_id),
  ]);
  const today = agencyDateKey(settings.timezone);
  const openOffers = [...new Set(listings.filter((listing) => listing.status === "active" || listing.status === "reserved").map((listing) => listing.offer_type))];
  const baseParams = matchBaseParams(query, PROPERTY_MATCH_KEYS, view, matches?.page ?? 1);
  // A viewing is scheduled on an active deal this property is a candidate on (rule 8: not when archived).
  const viewingDeals = opportunityLinks
    .filter((link) => link.relation === "candidate" && link.opportunity.status === "active")
    .map((link) => ({ id: link.opportunity.id, title: link.opportunity.title }));
  const attendeeOptions =
    tab === "deals" && property.status === "active"
      ? await new ViewingService(supabase).attendeeOptions(property.agency_id, viewingDeals.map((deal) => deal.id), [property.id])
      : { clients: {}, owners: {} };

  const t = await getTranslations("PropertyDetail");
  const tViewings = await getTranslations("Viewings");
  const tReport = await getTranslations("SellerReport");
  const enums = await getTranslations("Enums");
  const format = await getFormatter();
  const headline = propertyHeadline(enums, property);
  const place = [property.area?.name, property.settlement.name].filter(Boolean).join(", ");
  const m2 = (value: number) => t("squareMeters", { value: format.number(Number(value), { maximumFractionDigits: 2 }) });

  const attributes: { label: string; value: string }[] = [
    { label: t("type"), value: enums(`propertyType.${property.type}`) },
    ...(property.rooms ? [{ label: t("rooms"), value: String(property.rooms) }] : []),
    ...(property.area_m2 ? [{ label: t("areaM2"), value: m2(property.area_m2) }] : []),
    ...(property.plot_m2 ? [{ label: t("plotM2"), value: m2(property.plot_m2) }] : []),
    ...(property.floor !== null
      ? [{
          label: t("floor"),
          value: property.floors_total
            ? t("floorOfTotal", { floor: property.floor, total: property.floors_total })
            : String(property.floor),
        }]
      : property.floors_total
        ? [{ label: t("floorsTotal"), value: String(property.floors_total) }]
        : []),
    ...(property.construction ? [{ label: t("construction"), value: enums(`construction.${property.construction}`) }] : []),
    ...(property.year_built ? [{ label: t("yearBuilt"), value: String(property.year_built) }] : []),
  ];

  const location: { label: string; value: string }[] = [
    { label: t("settlement"), value: t("settlementWithProvince", { name: property.settlement.name, province: property.settlement.province }) },
    { label: t("area"), value: property.area?.name ?? t("none") },
    ...(property.address ? [{ label: t("address"), value: property.address }] : []),
    ...(property.location_note ? [{ label: t("locationNote"), value: property.location_note }] : []),
  ];

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {propertyCode(property)}
          </Badge>
          {property.status === "archived" && <Badge variant="secondary">{t("archived")}</Badge>}
          <MandateChips mandates={openMandates(mandates)} />
        </div>
        <h1 className="text-title text-ink">{t("title", { headline, place })}</h1>
        {property.address && <p className="text-body text-muted-foreground">{property.address}</p>}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Link href={`/properties/${property.id}/report`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          {tReport("button")}
        </Link>
        <PropertyActionsMenu
          propertyId={property.id}
          status={property.status}
          canDelete={hasRole(membership?.role, CONFIG_ROLES)}
        />
      </div>
    </header>
  );

  const overview = (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <DetailCard title={t("attributes")} rows={attributes} />
        <DetailCard title={t("location")} rows={location} />
      </div>

      <ListingSection property={property} listings={listings} />

      <MandateSection
        groups={mandatesByListing(listings, mandates)}
        parties={parties.current.map((party) => ({ contactId: party.contact_id, name: party.contact.display_name }))}
        today={today}
        readOnly={property.status === "archived"}
      />

      <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="property-work">
        <h2 id="property-work" className="mb-3 text-label uppercase text-muted-foreground">
          {t("work")}
        </h2>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t("assignedTo")}</dt>
            <dd className="font-medium">{property.assignee?.display_name ?? t("unassigned")}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t("createdAt")}</dt>
            <dd className="tabular-nums">{format.dateTime(new Date(property.created_at), { dateStyle: "medium" })}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground" title={tViewings("countHint")}>{tViewings("count")}</dt>
            <dd className="tabular-nums font-medium">{doneCount(viewings)}</dd>
          </div>
        </dl>
        {property.description && <p className="mt-4 whitespace-pre-line text-sm">{property.description}</p>}
      </section>
    </>
  );

  const dealsTab = (
    <>
      {matches && openOffers.length > 0 && (
        <OpportunityMatchesSection propertyId={property.id} offerTypes={openOffers} matches={matches} view={view} baseParams={baseParams} />
      )}
      <PropertyOpportunities
        links={opportunityLinks}
        viewingChips={chipByDeal(viewings)}
        offerChips={chipOfferByDeal(offers)}
        action={
          property.status === "active" ? (
            <ScheduleViewingDialog
              property={{
                id: property.id,
                code: propertyCode(property),
                label: [propertyCode(property), headline, place, property.area_m2 ? m2(property.area_m2) : null].filter(Boolean).join(" · "),
              }}
              deals={viewingDeals}
              brokers={brokers}
              defaultBrokerId={membership?.userId ?? null}
              clients={attendeeOptions.clients}
              owners={attendeeOptions.owners[property.id] ?? []}
            />
          ) : undefined
        }
      />
      <OffersReadonly offers={offers} today={today} />
    </>
  );

  const historyTab = (
    <section className="rounded-lg border border-border bg-surface p-5" aria-labelledby="property-history">
      <h2 id="property-history" className="mb-3 text-label uppercase text-muted-foreground">
        {t("history")}
      </h2>
      <PropertyActivity initialTimeline={timeline} propertyId={property.id} currentUserId={membership?.userId} />
    </section>
  );

  // A fresh `now` per render: relative times match between the server and hydration.
  return (
    <FreshNowProvider now={new Date().toISOString()}>
      <RecordView type="property" id={property.id} />
      <div className="space-y-6">
        <Link
          href="/properties"
          className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {t("backToList")}
        </Link>

        <DetailTabs
          header={header}
          tabLabel={t("tabs.label")}
          items={[
            { value: "overview", label: t("tabs.overview") },
            { value: "deals", label: t("tabs.deals"), count: opportunityLinks.length },
            { value: "history", label: t("history") },
          ]}
          defaultTab="overview"
          initialTab={tab}
          panels={{ overview, deals: tab === "deals" ? dealsTab : null, history: tab === "history" ? historyTab : null }}
          aside={<PartySection propertyId={property.id} current={parties.current} past={parties.past} />}
        />
      </div>
    </FreshNowProvider>
  );
}

function DetailCard({ title, rows }: { title: string; rows: { label: string; value: string }[] }) {
  return (
    <section className="rounded-lg border border-border bg-surface p-5">
      <h2 className="mb-3 text-label uppercase text-muted-foreground">{title}</h2>
      <dl className="space-y-2 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="text-right font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
