import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { createSupabaseServer } from "@/lib/supabase/server";
import { InquiryService } from "@/domain/inquiries/service";
import { LeadSourceRepository } from "@/domain/lead-sources/repository";
import { StageRepository } from "@/domain/stages/repository";
import { MemberRepository } from "@/domain/members/repository";
import { loadInquiryRowContext } from "./inquiry-row-context";
import { PAGE_SIZE, loadPage, pageInfo, parsePage } from "@/lib/pagination";
import { z } from "zod";
import { InquiriesPageClient } from "./inquiries-page-client";
import { FreshNowProvider } from "@/lib/i18n/fresh-now-provider";
import { getAgencySettings } from "@/domain/agencies/settings";
import { SmartListService } from "@/domain/smart-lists/service";
import { ExceptionRulesRepository } from "@/domain/exceptions/rules-repository";
import { RecordView } from "@/components/layout/record-view";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("inquiries") };
}


interface SearchParams {
  search?: string;
  status?: "new" | "contacted" | "converted" | "dismissed" | "all";
  page?: string;
  id?: string;
  /** A saved inquiry list being edited ("Edit filters"): the page shows "Update list". */
  list?: string;
}

export default async function InquiriesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const search = params.search ?? "";
  const status = params.status ?? "all";
  const id = params.id;
  const page = parsePage(params.page);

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
      <div className="mx-auto max-w-4xl">
        <p className="text-sm text-muted-foreground">
          {tErrors("noMembership")}
        </p>
      </div>
    );
  }

  // Fetch all required data in parallel
  const viewer = { userId: user.id, agencyId, role: membership?.role ?? "" };
  // Master-detail (spec ui-bright): the list always loads; `?id=` adds the selected inquiry for
  // the panel, through the same lookup the deep link used (agency-scoped; unknown → no panel).
  const settingsLoad = getAgencySettings(agencyId);
  const [paged, byId, leadSources, stages, brokers, settings, editingList, deskKpis, rules] = await Promise.all([
    loadPage(page, PAGE_SIZE, (offset, limit) =>
      new InquiryService(supabase).listPage(agencyId, {
        search: search || undefined,
        status: status === "all" ? undefined : status,
        limit,
        offset,
      })
    ),
    id ? loadInquiryById(supabase, agencyId, id).then((one) => one.rows[0] ?? null) : null,
    new LeadSourceRepository(supabase).findActive(agencyId),
    new StageRepository(supabase).findActive(agencyId),
    new MemberRepository(supabase).getActiveBrokers(agencyId),
    settingsLoad,
    params.list ? new SmartListService(supabase).findEditable(viewer, params.list, "inquiry") : null,
    // The desk figures: agency-wide, never following the list's filters (spec work-views rule 4).
    settingsLoad.then(({ timezone }) => new InquiryService(supabase).getDeskKpis(agencyId, timezone)),
    new ExceptionRulesRepository(supabase).resolve(agencyId),
  ]);
  // The target is the agency's "Unassigned inquiry" rule (AD-070), saved or default.
  const targetMinutes = rules.unassigned_inquiry.threshold;

  const inquiries = paged.rows;
  // The list row when the selection is on this page: it carries the call summary (last call,
  // pending retry) that the single lookup doesn't.
  const selected = (byId && inquiries.find((i) => i.id === byId.id)) ?? byId;
  const withSelected = selected && !inquiries.some((i) => i.id === selected.id) ? [...inquiries, selected] : inquiries;
  // The caller's matches load for the selected inquiry only (AD-069, plan answer 2).
  const locale = (await getLocale()) as Locale;
  const [{ inactiveAssigneeNames, joinedDeals }, history, callerMatches] = await Promise.all([
    loadInquiryRowContext(supabase, agencyId, withSelected, brokers),
    selected ? new InquiryService(supabase).getHistory(selected.id, agencyId) : [],
    selected ? new InquiryService(supabase).findCallerMatches(selected, agencyId, locale) : [],
  ]);

  // A fresh `now` per render: relative times match between the server and hydration.
  return (
    <FreshNowProvider now={new Date().toISOString()}>
      {/* The selected inquiry is the inquiry "page" (spec rule 11). */}
      {selected && <RecordView type="inquiry" id={selected.id} />}
      <div className="mx-auto max-w-6xl">
        <InquiriesPageClient
          inquiries={inquiries}
          selected={selected}
          history={history}
          callerMatches={callerMatches}
          deskKpis={deskKpis}
          targetMinutes={targetMinutes}
          pageInfo={paged.info}
          leadSources={leadSources}
          stages={stages}
          brokers={brokers}
          inactiveAssigneeNames={inactiveAssigneeNames}
          initialSearch={search}
          initialStatus={status}
          initialId={id}
          userRole={membership?.role}
          timeZone={settings.timezone}
          joinedDeals={joinedDeals}
          editingList={editingList}
        />
      </div>
    </FreshNowProvider>
  );
}

/** `?id=` deep link: the one inquiry, wherever it sits in the list; a bad or unknown id shows none. */
async function loadInquiryById(
  supabase: Awaited<ReturnType<typeof createSupabaseServer>>,
  agencyId: string,
  id: string
) {
  const valid = z.string().uuid().safeParse(id).success;
  const inquiry = valid ? await new InquiryService(supabase).getById(id, agencyId) : null;
  const rows = inquiry ? [inquiry] : [];
  return { rows, total: rows.length, info: pageInfo(1, PAGE_SIZE, rows.length) };
}
