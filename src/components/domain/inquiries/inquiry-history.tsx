"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { describeAudit } from "@/domain/timeline/audit-event";
import type { TimelineAudit } from "@/domain/timeline/types";
import { useRelativeTime } from "@/lib/i18n/use-relative-time";
import { AuditEventBody, auditEventTitle } from "@/components/domain/timeline/audit-event-view";

/**
 * The inquiry's history on its panel (spec data-history rule 3): collapsed "History (n)",
 * newest first, each entry with who made it ("System" without a user). Hidden when empty.
 */
export function InquiryHistory({ entries }: { entries: TimelineAudit[] }) {
  const t = useTranslations("Timeline");
  const tCard = useTranslations("InquiryCard");
  const ago = useRelativeTime();

  if (entries.length === 0) return null;

  return (
    <details className="group border-t border-border" data-testid="inquiry-history">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-label uppercase text-muted-foreground [&::-webkit-details-marker]:hidden">
        {tCard("history", { count: entries.length })}
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="space-y-3 px-4 pb-4">
        {entries.map((entry) => {
          const event = describeAudit(entry);
          return (
            <li key={entry.id} className="space-y-1 border-l-2 border-border pl-3 text-small" data-testid="inquiry-history-entry">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-medium text-foreground">{auditEventTitle(t, event)}</span>
                <span className="text-xs text-muted-foreground">
                  {entry.author ? entry.author.display_name || entry.author.email : t("system")} · {ago(entry.performed_at)}
                </span>
              </div>
              <div className="text-muted-foreground">
                <AuditEventBody event={event} data={entry} />
              </div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}
