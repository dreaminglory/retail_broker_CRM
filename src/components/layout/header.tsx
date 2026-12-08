"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { findNavItem } from "./nav-config";
import type { ShellUser } from "./shell-types";
import { MobileSidebar } from "./sidebar";
import { NewMenu } from "./new-menu";
import { NotificationBell } from "./notification-bell";
import type { RecentItem } from "@/domain/recent-views/types";

type HeaderProps = {
  user: ShellUser;
  agencyName: string;
  recent: RecentItem[];
  agencyLogoUrl: string | null;
  /** The bell's unread count, read by the layout on each page load. */
  unreadNotifications: number;
};

/**
 * Bright header: the breadcrumb (group › page), then + Ново and the bell at the right (app-polish
 * FR-SHL-01, FR-NTF-05).
 * Search and the profile menu live in the sidebar (founder, checkpoint 1).
 */
export function Header({ user, agencyName, recent, agencyLogoUrl, unreadNotifications }: HeaderProps) {
  const pathname = usePathname();
  const t = useTranslations("nav");
  const found = findNavItem(pathname);
  const onSubPage = found !== null && pathname !== found.item.href;

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-4 md:px-6">
      <MobileSidebar user={user} agencyName={agencyName} recent={recent} agencyLogoUrl={agencyLogoUrl} />

      <nav aria-label={t("breadcrumb")} className="min-w-0 flex-1">
        {found && (
          <ol className="flex min-w-0 items-center gap-2 text-body">
            <li className="hidden shrink-0 text-muted-foreground sm:block">{t(`groups.${found.group.key}`)}</li>
            <li aria-hidden className="hidden text-muted-foreground sm:block">
              <ChevronRight className="size-4" />
            </li>
            <li className="min-w-0 truncate">
              {onSubPage ? (
                <Link href={found.item.href} className="text-muted-foreground underline-offset-4 hover:text-ink hover:underline">
                  {t(found.item.key)}
                </Link>
              ) : (
                <span aria-current="page" className="font-semibold text-ink">
                  {t(found.item.key)}
                </span>
              )}
            </li>
          </ol>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-2">
        <NewMenu />
        <NotificationBell unread={unreadNotifications} />
      </div>
    </header>
  );
}
