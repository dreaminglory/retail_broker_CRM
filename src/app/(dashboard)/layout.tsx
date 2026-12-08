import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { createSupabaseServer } from "@/lib/supabase/server";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { CallIntentProvider } from "@/components/domain/calls/call-intent-provider";
import { getAgencySettings } from "@/domain/agencies/settings";
import { ViewingRepository } from "@/domain/viewings/repository";
import { RecentViewService } from "@/domain/recent-views/service";
import { NotificationService } from "@/domain/notifications/in-app/service";
import { agencyLogoUrl } from "@/lib/agency-logo";
import { getTranslations } from "next-intl/server";
import type { ShellUser } from "@/components/layout/shell-types";
import type { MemberRole } from "@/lib/roles";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Automatically accept any pending invitations using the secure RPC
  await supabase.rpc('accept_pending_invitations');

  // Now fetch the active membership, with the agency's name for the sidebar
  const { data: membership } = await supabase
    .from("agency_memberships")
    .select("agency_id, role, agencies(name, logo_path)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .single();

  if (!membership) {
    redirect("/onboarding");
  }

  // The post-call prompt offers "today 18:00" by the agency's clock, not the browser's.
  // "На оглед до …" on the user chip: one query on the member's scheduled viewings around now
  // (AC-11); the chip switches itself on and off from them. A failed read only leaves the role line
  // in place; it never blocks the app.
  const renderedAt = new Date();
  // "Последно отворени" (FR-SHL-02): a failed read leaves the section out, never blocks the app.
  // The bell's unread count (FR-NTF-05) is read on each page load; a failed read shows none.
  const [{ timezone }, viewings, recent, unreadNotifications] = await Promise.all([
    getAgencySettings(membership.agency_id),
    new ViewingRepository(supabase).aroundNowFor(user.id, membership.agency_id, renderedAt).catch(() => []),
    new RecentViewService(supabase).list(user.id, membership.agency_id).catch(() => []),
    new NotificationService(supabase).unreadCount(user.id, membership.agency_id).catch(() => 0),
  ]);

  const t = await getTranslations("header");
  const agency = membership.agencies as unknown as { name: string; logo_path: string | null } | null;
  const logoUrl = agencyLogoUrl(agency?.logo_path ?? null);
  const agencyName = agency?.name ?? t("myAgency");
  const shellUser: ShellUser = {
    fullName: (user.user_metadata?.full_name as string | undefined) || user.email || "",
    email: user.email ?? "",
    role: (membership.role as MemberRole) ?? "broker",
    viewings,
    renderedAt: renderedAt.toISOString(),
    timeZone: timezone,
    theme: parseTheme((await cookies()).get(THEME_COOKIE)?.value),
  };

  return (
    <CallIntentProvider timeZone={timezone}>
      <div className="flex h-screen overflow-hidden">
        {/* Sidebar */}
        <Sidebar user={shellUser} agencyName={agencyName} recent={recent} agencyLogoUrl={logoUrl} />

        {/* Main content */}
        <div className="flex flex-1 flex-col overflow-hidden w-full max-w-full">
          <Header
            user={shellUser}
            agencyName={agencyName}
            recent={recent}
            agencyLogoUrl={logoUrl}
            unreadNotifications={unreadNotifications}
          />
          <main className="relative flex-1 overflow-y-auto bg-background p-4 md:p-6">
            {children}
          </main>
        </div>
      </div>
    </CallIntentProvider>
  );
}
