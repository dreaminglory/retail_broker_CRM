"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ActiveBroker } from "@/domain/members/types";
import type { Viewing } from "@/domain/viewings/types";

type ListedViewing = Pick<Viewing, "id" | "scheduled_at" | "status" | "interest" | "feedback" | "assigned_to">;

/** A property's viewings on a deal, newest first: when, who showed it, how it went (AD-073). */
export function ViewingList({ viewings, brokers }: { viewings: ListedViewing[]; brokers: ActiveBroker[] }) {
  const t = useTranslations("Viewings");
  const enums = useTranslations("Enums");
  const format = useFormatter();
  if (viewings.length === 0) return null;

  return (
    <ul className="mt-2 space-y-1.5" aria-label={t("listLabel")}>
      {viewings.map((viewing) => {
        const broker = brokers.find((b) => b.id === viewing.assigned_to)?.display_name;
        return (
          <li key={viewing.id} className="text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="tabular-nums text-foreground">
                {format.dateTime(new Date(viewing.scheduled_at), { dateStyle: "medium", timeStyle: "short" })}
              </span>
              {broker && <span>· {broker}</span>}
              <Badge variant={viewing.status === "scheduled" ? "secondary" : "outline"}>{enums(`viewingStatus.${viewing.status}`)}</Badge>
              {viewing.interest && <Badge variant="outline">{t("interest", { interest: enums(`viewingInterest.${viewing.interest}`) })}</Badge>}
            </div>
            {viewing.feedback && <p className="mt-0.5 pl-5 italic text-foreground [overflow-wrap:anywhere]">„{viewing.feedback}“</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** "Оглед 20 ное": the chip a property shows for its latest viewing (deal.png, property-detail.png). */
export function ViewingChip({ at }: { at: string }) {
  const t = useTranslations("Viewings");
  const format = useFormatter();
  // A long month: Bulgarian ICU writes a short one as digits ("20.11"), the design reads "20 ное".
  return <Badge variant="secondary">{t("chip", { date: format.dateTime(new Date(at), { day: "numeric", month: "long" }) })}</Badge>;
}
