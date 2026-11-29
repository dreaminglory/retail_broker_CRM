import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { CONFIG_ROLES, hasRole } from "@/lib/roles";
import { getCurrentMembership } from "@/lib/membership";
import { createSupabaseServer } from "@/lib/supabase/server";
import { ExceptionRulesRepository } from "@/domain/exceptions/rules-repository";
import { RulesForm } from "./rules-form";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("rules") };
}

/** Правила и изключения (spec work-views rule 19, AD-070). Configuration is owner/manager only (AD-045). */
export default async function RulesSettingsPage() {
  const membership = await getCurrentMembership();
  if (!membership || !hasRole(membership.role, CONFIG_ROLES)) redirect("/settings");

  const repo = new ExceptionRulesRepository(await createSupabaseServer());
  const [rules, lastChange] = await Promise.all([repo.resolve(membership.agencyId), repo.lastChange(membership.agencyId)]);
  // A save changes the last change: the form starts again from what was saved.
  return <RulesForm key={lastChange?.at ?? "defaults"} rules={rules} lastChange={lastChange} />;
}
