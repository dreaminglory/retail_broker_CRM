import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import { MemberRepository } from "@/domain/members/repository";
import { getExceptionDataAction } from "./actions";
import { ExceptionsPageClient } from "./exceptions-page-client";
import { FreshNowProvider } from "@/lib/i18n/fresh-now-provider";
import { EXCEPTION_KINDS } from "@/domain/exceptions/view";
import { parseChoice } from "@/lib/url-state";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("exceptions") };
}

export default async function ExceptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; mine?: string; broker?: string }>;
}) {
  const params = await searchParams;
  // An unknown `?kind` shows all (spec rule 14); "Само моите" is `?mine=1` (rule 15).
  const kind = parseChoice(params.kind, [...EXCEPTION_KINDS, "all"] as const, "all");
  const mine = params.mine === "1";
  // A by-broker row (rule 16); the view ignores one that is not in the panel.
  const broker = typeof params.broker === "string" && params.broker.length <= 64 ? params.broker : null;
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Fetch membership to get role and agency
  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("agency_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!membership) redirect("/login");

  // Role guard: Only owners and managers
  if (!["owner", "manager"].includes(membership.role)) {
    redirect("/dashboard");
  }

  // Fetch all exception data for the dashboard
  const loaded = await getExceptionDataAction({ kind: kind === "all" ? null : kind, mine, broker });
  if (!loaded) {
    const t = await getTranslations("ExceptionsPage");
    return <div className="p-6">{t("loadFailed")}</div>;
  }

  const brokers = await new MemberRepository(supabase).getActiveBrokers(membership.agency_id);

  // A fresh `now` per render: relative times match between the server and hydration.
  return (
    <FreshNowProvider now={new Date().toISOString()}>
      <ExceptionsPageClient view={loaded.view} today={loaded.today} brokers={brokers} kind={kind} mine={mine} trend={loaded.trend} />
    </FreshNowProvider>
  );
}
