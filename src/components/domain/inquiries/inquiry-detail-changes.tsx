"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatPhoneForDisplay } from "@/domain/contacts/phone";
import type { AuditEvent, InquiryDetailChange } from "@/domain/timeline/audit-event";

type InquiryDetailsEvent = Extract<AuditEvent, { kind: "inquiryDetails" }>;

/**
 * One save of an inquiry's caller details, source or subject (AD-067): each changed field as
 * old → new, as contact detail entries. The message says "edited", never its text.
 */
export function InquiryDetailChanges({ event }: { event: InquiryDetailsEvent }) {
  const t = useTranslations("Timeline.inquiryDetails");

  const show = (change: InquiryDetailChange, value: string | null) => {
    if (value === null) return t("none");
    return change.field === "caller_phone" ? formatPhoneForDisplay(value) : value;
  };

  return (
    <dl className="space-y-1">
      {event.changes.map((change) =>
        change.changed ? (
          <div key={change.field}>
            <dt className="text-foreground">{t("descriptionEdited")}</dt>
          </div>
        ) : (
          <div key={change.field} className="flex flex-wrap items-baseline gap-x-2">
            <dt>{t(`fields.${change.field}`)}:</dt>
            <dd className="flex flex-wrap items-baseline gap-x-1.5 text-foreground [overflow-wrap:anywhere]">
              <span className="text-muted-foreground line-through decoration-muted-foreground/50">{show(change, change.from)}</span>
              <ArrowRight className="h-3 w-3 self-center text-muted-foreground" aria-hidden />
              <span className="font-medium">{show(change, change.to)}</span>
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}
