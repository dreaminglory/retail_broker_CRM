import { createSupabaseServer } from '@/lib/supabase/server';
import { getAuthContext } from '@/lib/actions';
import { hasRole, MANAGER_ROLES } from '@/lib/roles';
import { ProfileRepository } from '@/domain/profiles/repository';
import { ProfileForm } from './profile-form';
import { LanguageSwitcher } from './language-switcher';
import { DigestToggle } from './digest-toggle';
import { WeeklyReportToggle } from './weekly-report-toggle';
import { NotificationPrefs } from './notification-prefs';

import { getTranslations } from "next-intl/server";

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("profile") };
}


export default async function ProfileSettingsPage() {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const repo = new ProfileRepository(supabase);
  const profile = await repo.getProfile(user.id);
  const { role } = await getAuthContext();
    const t = await getTranslations("SettingsProfile");

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8">
        <h1 className="text-title text-ink">{t("title")}</h1>
        <p className="mt-1 text-body text-muted-foreground">
          {t("description")}
        </p>
      </div>

      <div className="rounded-lg border border-border bg-surface p-6">
        <div className="mb-6 space-y-1">
          <label className="text-sm font-medium text-muted-foreground">
            {t("emailLabel")}
          </label>
          <p className="text-sm">{profile?.email ?? user.email}</p>
        </div>

        <ProfileForm
          currentDisplayName={profile?.display_name ?? ''}
        />

        <LanguageSwitcher
          currentLocale={profile?.locale ?? 'bg'}
        />
      </div>

      {/* Известия (FR-NTF-06): the bell kinds, then the existing daily-digest switch. */}
      <section aria-labelledby="notifications-heading" className="mt-6 rounded-lg border border-border bg-surface p-6">
        <h2 id="notifications-heading" className="text-body-strong text-ink">{t("notifications.title")}</h2>
        <p className="mt-1 text-small text-muted-foreground">{t("notifications.help")}</p>
        <div className="mt-3">
          <NotificationPrefs current={profile?.notification_prefs ?? {}} />
        </div>
        <DigestToggle
          currentEnabled={profile?.digest_enabled ?? true}
        />
        {hasRole(role, MANAGER_ROLES) && (
          <WeeklyReportToggle currentEnabled={profile?.weekly_report_enabled ?? true} />
        )}
      </section>
    </div>
  );
}
