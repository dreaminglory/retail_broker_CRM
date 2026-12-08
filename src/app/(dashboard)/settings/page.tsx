import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CONFIG_ROLES, hasRole } from "@/lib/roles";
import { getCurrentMembership } from "@/lib/membership";
import { Settings, Radio, ChevronRight, User, Users, MapPin, Building2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("settings") };
}


interface SettingSection {
  href: string;
  icon: LucideIcon;
  title: string;
  description: string;
  available: boolean;
  badge?: string;
  /** Shown to owners and managers only (AD-045). */
  configOnly?: boolean;
}



export default async function SettingsPage() {
  const t = await getTranslations("settings");
  const membership = await getCurrentMembership();
  const canConfigure = hasRole(membership?.role, CONFIG_ROLES);

  const settingSections: SettingSection[] = [
    {
      href: "/settings/profile",
      icon: User,
      title: t("profile"),
      description: t("profileDesc"),
      available: true,
    },
    {
      href: "/settings/agency",
      icon: Building2,
      title: t("agencyProfile"),
      description: t("agencyProfileDesc"),
      available: true,
    },
    {
      href: "/settings/team",
      icon: Users,
      title: t("team"),
      description: t("teamDesc"),
      available: true,
    },
    {
      href: "/settings/lead-sources",
      icon: Radio,
      title: t("leadSources"),
      description: t("leadSourcesDesc"),
      available: true,
      configOnly: true,
    },
    {
      href: "/settings/stages",
      icon: Settings,
      title: t("pipelineStages"),
      description: t("pipelineStagesDesc"),
      available: true,
      configOnly: true,
    },
    {
      href: "/settings/areas",
      icon: MapPin,
      title: t("areas"),
      description: t("areasDesc"),
      available: true,
      configOnly: true,
    },
  ];
  return (
    <div className="w-full">
      <div className="mb-6">
        <h2 className="text-title text-ink">{t("overview")}</h2>
        <p className="mt-1 text-body text-muted-foreground">{t("overviewDesc")}</p>
      </div>

      <div className="space-y-3">
        {settingSections.filter((section) => canConfigure || !section.configOnly).map((section) => {
          const Icon = section.icon;
          if (!section.available) {
            return (
              <div
                key={section.href}
                className="flex items-center justify-between rounded-lg border bg-card p-5 opacity-50 cursor-not-allowed"
              >
                <div className="flex items-center gap-4">
                  <div className="rounded-md bg-muted p-2">
                    <Icon className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{section.title}</p>
                      {section.badge && (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                          {section.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {section.description}
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </div>
            );
          }

          return (
            <Link
              key={section.href}
              href={section.href}
              className="flex items-center justify-between rounded-lg border border-border bg-surface p-5 transition-colors hover:border-info-line"
            >
              <div className="flex items-center gap-4">
                <div className="rounded-md bg-accent p-2">
                  <Icon className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="font-medium">{section.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {section.description}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}
