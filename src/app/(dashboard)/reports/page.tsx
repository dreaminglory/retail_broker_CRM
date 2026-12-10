import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { getAgencySettings } from "@/domain/agencies/settings";
import { comparisonSpan, periodSpan } from "@/domain/reports/periods";
import { ReportService } from "@/domain/reports/service";
import { brokerTableParamsSchema } from "@/domain/reports/validation";
import { BrokerTable } from "@/components/domain/reports/broker-table";
import { ReportsHeader } from "@/components/domain/reports/reports-header";
import { CONFIG_ROLES, hasRole } from "@/lib/roles";
import { createSupabaseServer } from "@/lib/supabase/server";
import { agencyDateKey } from "@/lib/time/agency-day";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("reports") };
}

/** Показатели на екипа (manager-insight): the per-broker table; a broker sees the total and their own row. */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = brokerTableParamsSchema.parse(await searchParams);
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // The layout redirects too, but a page renders in parallel with it: a stale session lands here.
  if (!user) redirect("/login");

  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("role, agency_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();
  if (!membership) redirect("/login");

  const settings = await getAgencySettings(membership.agency_id);
  const today = agencyDateKey(settings.timezone);
  const isManager = hasRole(membership.role, CONFIG_ROLES);
  const ownMemberId = isManager ? null : user.id;

  const { data } = await new ReportService(supabase).brokerTable(
    params.period,
    { sort: params.sort, dir: params.dir },
    today,
    ownMemberId,
  );
  const span = periodSpan(params.period, today);

  const comparison = comparisonSpan(params.period, span);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ReportsHeader period={params.period} span={span} comparison={comparison} sort={data.sort} />
      <BrokerTable data={data} period={params.period} span={span} comparison={comparison} ownMemberId={ownMemberId} />
    </div>
  );
}
