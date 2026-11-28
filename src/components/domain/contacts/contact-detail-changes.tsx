"use client";

import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import type { AuditEvent, ContactDetailChange } from "@/domain/timeline/audit-event";

type ContactDetailsEvent = Extract<AuditEvent, { kind: "contactDetails" }>;

/**
 * One save of a contact's details on its timeline (AD-067): each changed field as old → new,
 * the same look as a requirement change. Notes say "edited", never their text.
 */
export function ContactDetailChanges({ event }: { event: ContactDetailsEvent }) {
  const t = useTranslations("Timeline.contactDetails");

  const show = (change: ContactDetailChange, value: string | null) => {
    if (value === null) return t("none");
    if (change.field === "type") return t.has(`types.${value}` as never) ? t(`types.${value}` as never) : value;
    return value;
  };

  return (
    <dl className="space-y-1">
      {event.changes.map((change) =>
        change.changed ? (
          <div key={change.field}>
            <dt className="text-foreground">{t("notesEdited")}</dt>
          </div>
        ) : (
          <div key={change.field} className="flex flex-wrap items-baseline gap-x-2">
            <dt>{t(`fields.${change.field}`)}:</dt>
            <dd className="flex flex-wrap items-baseline gap-x-1.5 text-foreground">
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
