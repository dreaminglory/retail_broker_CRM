import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import type { Locale } from "@/i18n/config";
import { FreshNowProvider } from "@/lib/i18n/fresh-now-provider";
import { hrefWithParam } from "@/lib/url-state";
import { ContactPanel } from "@/components/domain/contacts/contact-panel";
import { loadContactDetail } from "./contact-data";
import { createSupabaseServer } from "@/lib/supabase/server";
import { ContactService } from "@/domain/contacts/service";
import { parseContactListFilters } from "@/domain/contacts/list-filters";
import { MemberRepository } from "@/domain/members/repository";
import type { ResponsibleMember } from "@/components/domain/contacts/contact-list-table";
import { PAGE_SIZE, loadPage, pageInfo, parsePage } from "@/lib/pagination";
import { ContactsPageClient } from "./contacts-page-client";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("contacts") };
}


interface SearchParams {
  search?: string;
  status?: string;
  /** The role tab (spec app-polish rule 1). */
  role?: string;
  /** A member id or `none` (rule 3). */
  broker?: string;
  temperature?: string;
  page?: string;
  /** The contact shown in the panel (spec ui-bright, master-detail). */
  id?: string;
}

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const filters = parseContactListFilters({ ...params });
  const search = filters.search ?? "";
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

  const service = new ContactService(supabase);
  const locale = (await getLocale()) as Locale;
  // The panel loads through the contact page's own loader (agency-scoped): no new query, and an
  // unknown or other agency's id gives no panel.
  const validId = !!params.id && z.string().uuid().safeParse(params.id).success;
  const members = new MemberRepository(supabase);
  const [paged, detail, counts, brokers] = await Promise.all([
    agencyId
      ? loadPage(page, PAGE_SIZE, (offset, limit) => service.listPage(agencyId, { ...filters, limit, offset }))
      : { rows: [], total: 0, info: pageInfo(1, PAGE_SIZE, 0) },
    agencyId && validId ? loadContactDetail(supabase, agencyId, params.id!, locale) : null,
    agencyId ? service.listCounts() : { all: 0, buyer: 0, owner: 0, tenant: 0, noResponsible: 0 },
    agencyId ? members.getActiveBrokers(agencyId) : [],
  ]);
  // Each row shows its responsible broker's initials: active members from the filter's list, a
  // deactivated one by name (greyed).
  const deactivated = agencyId
    ? await members.getDeactivatedNames(agencyId, paged.rows.map((row) => row.responsible_id))
    : {};
  const responsibleMembers: Record<string, ResponsibleMember> = {
    ...Object.fromEntries(Object.entries(deactivated).map(([id, name]) => [id, { name, active: false }])),
    ...Object.fromEntries(brokers.map((b) => [b.id, { name: b.display_name, active: true }])),
  };

  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  ).toString();

  return (
    <FreshNowProvider now={new Date().toISOString()}>
      <div className="mx-auto max-w-6xl">
        <ContactsPageClient
          contacts={paged.rows}
          pageInfo={paged.info}
          filters={filters}
          initialSearch={search}
          counts={counts}
          brokers={brokers.map((b) => ({ id: b.id, name: b.display_name }))}
          members={responsibleMembers}
          agencyId={agencyId}
          userRole={membership?.role ?? "broker"}
          selectedId={detail?.contact.id ?? null}
          panel={
            detail ? (
              <ContactPanel detail={detail} backHref={hrefWithParam("/contacts", query, "id", null)} currentUserId={user?.id} />
            ) : null
          }
        />
      </div>
    </FreshNowProvider>
  );
}
