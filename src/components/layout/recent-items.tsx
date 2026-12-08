"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Briefcase, Building2, Inbox, User, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { recentHref } from "@/domain/recent-views/assemble";
import type { RecentDetail, RecentEntityType, RecentItem } from "@/domain/recent-views/types";
import { RECENT_VIEWS_EVENT } from "./record-view";

const ICONS: Record<RecentEntityType, LucideIcon> = {
  contact: User,
  opportunity: Briefcase,
  property: Building2,
  inquiry: Inbox,
};

function useSubline() {
  const t = useTranslations("RecentItems");
  const enums = useTranslations("Enums");
  const format = useFormatter();
  return (detail: RecentDetail): string => {
    switch (detail.type) {
      case "contact":
        return detail.role ? t(`roles.${detail.role}`) : t("types.contact");
      case "opportunity":
        return enums(`opportunityType.${detail.dealType}` as never);
      case "property": {
        const kind =
          detail.propertyType === "apartment" && detail.rooms
            ? enums("propertyRooms", { rooms: String(detail.rooms) })
            : enums(`propertyType.${detail.propertyType}` as never);
        return detail.areaM2 ? `${kind} · ${t("area", { area: format.number(detail.areaM2, { maximumFractionDigits: 0 }) })}` : kind;
      }
      case "inquiry":
        return detail.sourceName ?? t("types.inquiry");
    }
  };
}

/**
 * "Последно отворени" above the user block (FR-SHL-02): the five newest records the user opened,
 * from the layout, then from each RecordView's event.
 */
export function RecentItems({ initial, renderedAt, onNavigate }: { initial: RecentItem[]; renderedAt: string; onNavigate?: () => void }) {
  const t = useTranslations("RecentItems");
  const format = useFormatter();
  const subline = useSubline();
  const [items, setItems] = useState(initial);
  const [now, setNow] = useState(() => new Date(renderedAt));

  useEffect(() => {
    function onUpdate(event: Event) {
      setItems((event as CustomEvent<RecentItem[]>).detail);
      setNow(new Date());
    }
    window.addEventListener(RECENT_VIEWS_EVENT, onUpdate);
    return () => window.removeEventListener(RECENT_VIEWS_EVENT, onUpdate);
  }, []);

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="recent-items-title" className="border-t border-border px-3 pt-3 pb-1">
      <p id="recent-items-title" className="px-3 pb-1 text-label text-muted-foreground uppercase">
        {t("title")}
      </p>
      <ul className="space-y-0.5">
        {items.map((item) => {
          const Icon = ICONS[item.type];
          return (
            <li key={`${item.type}:${item.id}`}>
              <Link
                href={recentHref(item.type, item.id)}
                onClick={onNavigate}
                className="flex items-start gap-3 rounded-md px-3 py-1.5 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar"
              >
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body text-ink">{item.title || t("unknownCaller")}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {subline(item.detail)} · {format.relativeTime(new Date(item.viewedAt), now)}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
