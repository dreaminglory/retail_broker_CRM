import { notFound, redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import { OpportunityService } from "@/domain/opportunities/service";
import { StageRepository } from "@/domain/stages/repository";
import { LeadSourceRepository } from "@/domain/lead-sources/repository";
import { ContactService } from "@/domain/contacts/service";
import { TaskService } from "@/domain/tasks/service";
import { TimelineService } from "@/domain/timeline/service";
import { MemberRepository } from "@/domain/members/repository";
import { getAgencySettings } from "@/domain/agencies/settings";
import { getLocale, getTranslations } from "next-intl/server";
import { SmartListService } from "@/domain/smart-lists/service";
import { resolveListScope } from "@/domain/smart-lists/built-in";
import { parseQueueView } from "@/domain/smart-lists/queue";
import { QueueBar } from "@/components/domain/smart-lists/queue-bar";
import { OpportunityPropertyService } from "@/domain/opportunity-properties/service";
import { RequirementService } from "@/domain/requirements/service";
import { MatchingService } from "@/domain/matching/service";
import { PropertyMatchesSection } from "@/components/domain/matching/property-matches-section";
import { MATCH_PREVIEW_SIZE } from "@/components/domain/matching/match-list-controls";
import { DEAL_MATCH_KEYS, matchBaseParams, parseMatchView } from "@/components/domain/matching/match-params";
import type { Locale } from "@/i18n/config";
import { ViewingService } from "@/domain/viewings/service";
import { OfferService } from "@/domain/offers/service";
import { CONFIG_ROLES, hasRole } from "@/lib/roles";
import type { DealViewingContext } from "@/components/domain/viewings/schedule-viewing-dialog";
import { OpportunityDetailClient } from "./opportunity-detail-client";
import { DEAL_TABS } from "./deal-tabs";
import { parseChoice } from "@/lib/url-state";
import { FreshNowProvider } from "@/lib/i18n/fresh-now-provider";
import { RecordView } from "@/components/layout/record-view";

export default async function OpportunityDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // The layout redirects too, but a page renders in parallel with it: a stale session lands here.
  if (!user) redirect("/login");

  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("agency_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  const agencyId = membership?.agency_id ?? "";
  if (!agencyId) notFound();

  // Opened from a smart list: the queue bar (spec: smart-lists, rule 7). The list is only resolved
  // here, for its name and access; the steps run when they are clicked.
  const queue = parseQueueView(query, id);
  const queueListPromise = queue
    ? new SmartListService(supabase).resolve(
        { userId: user.id, agencyId, role: membership?.role ?? "" },
        queue.listId,
        resolveListScope(membership?.role ?? "", queue.scope)
      )
    : Promise.resolve(null);

  // Fetch opportunity first to ensure it exists
  const opportunity = await new OpportunityService(supabase).getById(id, agencyId);
  if (!opportunity) notFound();

  // Fetch parallel dependencies
  const locale = (await getLocale()) as Locale;
  const hasRequirement = opportunity.type === "buyer" || opportunity.type === "tenant";
  // Matches (spec: matching): only buyer and tenant deals that are still open. A deal without a
  // requirement has no matches, so the database returns an empty page for it.
  const view = parseMatchView(query);
  const showMatches = hasRequirement && (opportunity.status === "active" || opportunity.status === "nurture");
  // Scheduling a viewing from the Имоти tab and the match rows (property-deals): an active buyer
  // or tenant deal. The owners of every property shown there load in one query, as soon as the
  // links and the matches are in, alongside the rest of the page.
  const canScheduleViewing = hasRequirement && opportunity.status === "active";
  const linksPromise = new OpportunityPropertyService(supabase).listForOpportunity(id, agencyId, locale);
  const matchesPromise = showMatches
    ? new MatchingService(supabase).forOpportunity(id, agencyId, locale, {
        includeLinked: view.linked,
        page: view.all ? view.page : 1,
        pageSize: view.all ? undefined : MATCH_PREVIEW_SIZE,
      })
    : null;
  const ownersPromise = canScheduleViewing
    ? Promise.all([linksPromise, matchesPromise]).then(async ([links, found]) =>
        (
          await new ViewingService(supabase).attendeeOptions(agencyId, [], [
            ...links.map((link) => link.property_id),
            ...(found?.rows ?? []).map((match) => match.property_id),
          ])
        ).owners
      )
    : null;
  const [stages, leadSources, contacts, tasks, timeline, brokers, settings, propertyLinks, requirement, matches, deactivatedOwners, viewings, owners, offers, subjectOffers] = await Promise.all([
    new StageRepository(supabase).findActive(agencyId),
    new LeadSourceRepository(supabase).findActive(agencyId),
    // Only the contacts this opportunity links to, with their methods for the call links
    // (spec phone-loop rule 1); pickers search the agency on demand.
    new ContactService(supabase).getByIdsWithMethods(
      [
        ...new Set(
          [opportunity.primary_contact_id, ...opportunity.participants.map((p) => p.contact_id)].filter(
            (id): id is string => !!id
          )
        ),
      ],
      agencyId
    ),
    new TaskService(supabase).list(agencyId, { opportunityId: id }),
    new TimelineService(supabase).getOpportunityTimeline(id, agencyId),
    new MemberRepository(supabase).getActiveBrokers(agencyId),
    getAgencySettings(agencyId),
    linksPromise,
    // Seller and landlord deals have no requirement (rule 1).
    hasRequirement ? new RequirementService(supabase).getForOpportunity(id, agencyId, locale) : null,
    matchesPromise,
    // An owner deactivated since still shows, labelled (spec data-history rule 13).
    new MemberRepository(supabase).getDeactivatedNames(agencyId, [opportunity.assigned_to]),
    // The deal's viewings, one query, shown per linked property (property-deals).
    hasRequirement ? new ViewingService(supabase).listForDeal(id, agencyId) : [],
    ownersPromise,
    // The deal's offers, one query, shown per linked property (property-deals, AD-074).
    hasRequirement ? new OfferService(supabase).listForDeal(id, agencyId) : [],
    // A seller or landlord deal shows its subject property's offers, read-only (FR-OFF-05).
    hasRequirement
      ? []
      : linksPromise.then(async (links) => {
          const subject = links.find((link) => link.relation === "subject");
          return subject ? new OfferService(supabase).listForProperty(subject.property_id, agencyId) : [];
        }),
  ]);

  const baseParams = matchBaseParams(query, DEAL_MATCH_KEYS, view, matches?.page ?? 1);

  const viewing: DealViewingContext | undefined = owners
    ? {
        deal: { id: opportunity.id, title: opportunity.title },
        brokers,
        defaultBrokerId: user?.id ?? null,
        clients: contacts.map((contact) => ({ contact_id: contact.id, name: contact.display_name ?? "" })),
        owners,
      }
    : undefined;

  const queueList = await queueListPromise;
  const queueListName =
    queueList?.kind === "built-in" ? (await getTranslations())(queueList.list.nameKey as never) : queueList?.list.name ?? "";
  const queueBar =
    queue && queueList && queueList.entity === "opportunity" ? (
      <QueueBar
        listId={queueList.id}
        listName={queueListName}
        pos={queue.pos}
        total={queue.total}
        sortKey={queue.sortKey}
        scope={resolveListScope(membership?.role ?? "", queue.scope)}
      />
    ) : null;

  // A fresh `now` per render: relative times match between the server and hydration.
  return (
    <FreshNowProvider now={new Date().toISOString()}>
      <RecordView type="opportunity" id={opportunity.id} />
      <div className="mx-auto max-w-5xl">
        <OpportunityDetailClient
          opportunity={opportunity}
          stages={stages}
          leadSources={leadSources}
          contacts={contacts}
          brokers={brokers}
          deactivatedOwnerName={opportunity.assigned_to ? deactivatedOwners[opportunity.assigned_to] : undefined}
          tasks={tasks}
          timeline={timeline}
          currentUserId={user?.id}
          timeZone={settings.timezone}
          propertyLinks={propertyLinks}
          viewing={viewing}
          viewings={viewings}
          offers={offers}
          subjectOffers={subjectOffers}
          canCorrectDeposit={hasRole(membership?.role, CONFIG_ROLES)}
          canClose={hasRole(membership?.role, CONFIG_ROLES) || opportunity.assigned_to === user.id}
          requirement={requirement}
          initialTab={parseChoice(query.tab, DEAL_TABS, "path")}
          matchesSection={
            matches ? (
              <PropertyMatchesSection
                opportunityId={id}
                opportunityType={opportunity.type}
                hasRequirement={!!requirement}
                matches={matches}
                view={view}
                baseParams={baseParams}
                viewing={viewing}
              />
            ) : null
          }
        />
        {queueBar}
      </div>
    </FreshNowProvider>
  );
}
