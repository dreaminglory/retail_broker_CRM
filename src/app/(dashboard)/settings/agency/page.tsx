import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getCurrentMembership } from "@/lib/membership";
import { AgencyProfileService } from "@/domain/agencies/profile";
import { agencyLogoUrl } from "@/lib/agency-logo";
import { AgencyForm } from "./agency-form";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("agencyProfile") };
}

/** Settings → Агенция → Профил на агенцията (FR-SET-07). Owner edits; others read it. */
export default async function AgencySettingsPage() {
  const membership = await getCurrentMembership();
  if (!membership) notFound();
  const supabase = await createSupabaseServer();
  const profile = await new AgencyProfileService(supabase).get(membership.agencyId);
  const t = await getTranslations("SettingsAgency");

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8">
        <h1 className="text-title text-ink">{t("title")}</h1>
        <p className="mt-1 text-body text-muted-foreground">{t("description")}</p>
      </div>
      <AgencyForm
        agencyId={profile.id}
        name={profile.name}
        timezone={profile.timezone}
        logoPath={profile.logoPath}
        logoUrl={agencyLogoUrl(profile.logoPath)}
        canEdit={membership.role === "owner"}
      />
    </div>
  );
}
