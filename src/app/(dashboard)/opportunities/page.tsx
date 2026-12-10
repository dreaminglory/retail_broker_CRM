import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { RequirementService } from "@/domain/requirements/service";
import { createSupabaseServer } from "@/lib/supabase/server";
import { OpportunityService } from "@/domain/opportunities/service";
import { StageRepository } from "@/domain/stages/repository";
import { LeadSourceRepository } from "@/domain/lead-sources/repository";
import { MemberRepository } from "@/domain/members/repository";
import { OpportunitiesPageClient } from "./opportunities-page-client";
import type { Opportunity, OpportunityType } from "@/domain/opportunities/types";
import { PAGE_SIZE, loadPage, parsePage } from "@/lib/pagination";
import { parseOpportunityListFilters } from "@/domain/opportunities/validation";
import { SmartListService } from "@/domain/smart-lists/service";
import { CONFIG_ROLES, hasRole } from "@/lib/roles";
import { getAgencySettings } from "@/domain/agencies/settings";
import { pageInfo as buildPageInfo } from "@/lib/pagination";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("opportunities") };
}


interface SearchParams {
  search?: string;
  status?: "active" | "won" | "lost" | "nurture" | "archived" | "all";
  stage?: string;
  type?: OpportunityType | "all";
  broker?: string;
  temperature?: string;
  source?: string;
  next?: string;
  untouched?: string;
  matches?: string;
  viewings?: string;
  offers?: string;
  page?: string;
  /** `board` shows the deal board instead of the list. */
  view?: string;
  /** A saved list being edited ("Edit filters"): the page shows "Update list". */
  list?: string;
}

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const search = params.search ?? "";
  const status = params.status ?? "active";
  const stage = params.stage ?? "all";
  const type = params.type ?? "all";
  const page = parsePage(params.page);
  const view = params.view === "board" ? "board" : "list";
  const { assignedTo, temperature, sourceId, nextAction, noTouchDays, hasNewMatches, viewingFeedbackDue, offerPending } =
    parseOpportunityListFilters(params);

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

  if (!agencyId) {
    const tErrors = await getTranslations("errors");
    return (
      <div className="mx-auto max-w-5xl">
        <p className="text-sm text-muted-foreground">
          {tErrors("noMembership")}
        </p>
      </div>
    );
  }

  const locale = (await getLocale()) as Locale;
  const filterOptions = {
    search: search || undefined,
    stageId: stage === "all" ? undefined : stage,
    type: type === "all" ? ("all" as const) : type,
    assignedTo,
    temperature,
    sourceId,
    nextAction,
    noTouchDays,
    hasNewMatches,
    viewingFeedbackDue,
    offerPending,
  };
  // The board shows active deals only (status filter hidden), so it never reads the list page.
  const settings = view === "board" ? await getAgencySettings(agencyId) : null;
  const boardPromise = settings
    ? new OpportunityService(supabase).boardPage(agencyId, filterOptions, settings.timezone)
    : null;
  const pagedPromise = boardPromise
    ? Promise.resolve({ rows: [] as Opportunity[], total: 0, info: buildPageInfo(1, PAGE_SIZE, 0) })
    : loadPage(page, PAGE_SIZE, (offset, limit) =>
    new OpportunityService(supabase).listPage(agencyId, {
      ...filterOptions,
      status: status === "all" ? "all" : status,
      limit,
      offset,
    })
  );

  // Fetch all required data in parallel; the rows' summary lines (FR-REQ-05) as soon as the page is in.
  const viewer = { userId: user.id, agencyId, role: membership?.role ?? "" };
  const [board, paged, requirementSummaries, stages, leadSources, brokers, editingList] = await Promise.all([
    boardPromise,
    pagedPromise,
    pagedPromise.then((paged) => new RequirementService(supabase).getSummaries(paged.rows, agencyId, locale)),
    new StageRepository(supabase).findAll(agencyId),
    new LeadSourceRepository(supabase).findActive(agencyId),
    new MemberRepository(supabase).getActiveBrokers(agencyId),
    params.list ? new SmartListService(supabase).findEditable(viewer, params.list, "opportunity") : null,
  ]);
  // Owners deactivated since still show on their deals, labelled (spec data-history rule 13).
  const deactivatedOwners = await new MemberRepository(supabase).getDeactivatedNames(
    agencyId,
    board
      ? board.columns.flatMap((column) => column.cards.map((card) => card.assignedTo))
      : paged.rows.map((row) => row.assigned_to),
  );

  return (
    <div className={view === "board" ? "mx-auto max-w-7xl" : "mx-auto max-w-5xl"}>
      <OpportunitiesPageClient
        opportunities={paged.rows}
        requirementSummaries={requirementSummaries}
        pageInfo={paged.info}
        stages={stages.filter((s) => !s.is_terminal)}
        allStages={stages}
        board={board}
        boardNow={new Date().toISOString()}
        boardTimeZone={settings?.timezone ?? ""}
        boardCurrency={settings?.default_currency ?? "EUR"}
        viewer={{ userId: user.id, role: membership?.role ?? "" }}
        initialView={view}
        leadSources={leadSources}
        brokers={brokers}
        deactivatedOwners={deactivatedOwners}
        initialSearch={search}
        initialStatus={status}
        initialStage={stage}
        initialType={type}
        initialBroker={assignedTo ?? "all"}
        initialTemperature={temperature ?? "all"}
        initialSource={sourceId ?? "all"}
        initialNextAction={nextAction ?? "all"}
        initialUntouched={noTouchDays ? String(noTouchDays) : "all"}
        initialMatches={hasNewMatches ? "new" : "all"}
        initialViewings={viewingFeedbackDue ? "feedback" : "all"}
        initialOffers={offerPending ? "pending" : "all"}
        editingList={editingList}
        canBulkEdit={hasRole(membership?.role, CONFIG_ROLES)}
      />
    </div>
  );
}
