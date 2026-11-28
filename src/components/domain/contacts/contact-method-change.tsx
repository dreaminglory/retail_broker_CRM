"use client";

import { useTranslations } from "next-intl";
import { formatPhoneForDisplay } from "@/domain/contacts/phone";
import type { AuditEvent } from "@/domain/timeline/audit-event";

type ContactMethodEvent = Extract<AuditEvent, { kind: "contactMethod" }>;

/** Phone-like methods are stored E.164 and shown grouped; emails and others as stored. */
const PHONE_TYPES = new Set(["phone", "viber", "whatsapp"]);

/**
 * A phone, email or messenger added, removed or made primary (AD-067). A removed value stays
 * readable here: it is the only place the old number is kept.
 */
export function ContactMethodChange({ event }: { event: ContactMethodEvent }) {
  const tEnum = useTranslations("Enums");
  const type = tEnum.has(`contactMethod.${event.type}` as never) ? tEnum(`contactMethod.${event.type}` as never) : event.type;
  const value = PHONE_TYPES.has(event.type) ? formatPhoneForDisplay(event.value) : event.value;

  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span>{type}:</span>
      <span className={event.event === "removed" ? "font-medium text-muted-foreground" : "font-medium text-foreground"}>
        {value}
      </span>
      {event.label && <span className="text-muted-foreground">({event.label})</span>}
    </p>
  );
}
