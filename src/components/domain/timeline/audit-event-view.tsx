"use client";

import Link from "next/link";
import { ArrowRightLeft } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { RequirementChanges } from "@/components/domain/requirements/requirement-changes";
import { ContactDetailChanges } from "@/components/domain/contacts/contact-detail-changes";
import { ContactMethodChange } from "@/components/domain/contacts/contact-method-change";
import { InquiryDetailChanges } from "@/components/domain/inquiries/inquiry-detail-changes";
import type { AuditEvent } from "@/domain/timeline/audit-event";
import type { TimelineAudit } from "@/domain/timeline/types";

type Translator = ReturnType<typeof useTranslations>;

/** A label from `namespace.value` when it exists, else the raw value. */
function label(t: Translator, key: string, fallback: string) {
  return t.has(key as never) ? t(key as never) : fallback;
}

function Change({ from, to }: { from: string; to: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="outline">{from}</Badge>
      <ArrowRightLeft className="h-3 w-3" aria-hidden />
      <Badge variant="default">{to}</Badge>
    </div>
  );
}

const code = (value: number | null) => (value === null ? "" : `#${value}`);

export function auditEventTitle(t: Translator, event: AuditEvent): string {
  switch (event.kind) {
    case "created":
      return t("events.created");
    case "stage":
      return t("events.stageChanged");
    case "assignment":
      return t("events.assignmentChanged");
    case "opportunityStatus":
      return t("events.statusChanged");
    case "propertyCreated":
      return event.imported ? t("events.propertyImported") : t("events.propertyCreated");
    case "propertyStatus":
      return t("events.propertyStatusChanged");
    case "listingCreated":
      return t("events.listingCreated");
    case "listingPrice":
      return t("events.listingPriceChanged");
    case "listingStatus":
      return t("events.listingStatusChanged");
    case "propertyLink":
      // The line under the title names the other side: the deal, or the property's code.
      if (event.from === null) return t("events.propertyLinkAdded");
      if (event.to === null) return t("events.propertyLinkRemoved");
      return t("events.propertyLinkChanged");
    case "requirement":
      if (event.event === "created") return t("events.requirementCreated");
      if (event.event === "removed") return t("events.requirementRemoved");
      return t("events.requirementChanged");
    case "contactDetails":
      return t("events.contactDetailsChanged");
    case "contactMethod":
      if (event.event === "added") return t("events.contactMethodAdded");
      if (event.event === "removed") return t("events.contactMethodRemoved");
      return t("events.contactMethodPrimary");
    case "inquiryDetails":
      return t("events.inquiryDetailsChanged");
    case "inquiryStatus":
      return t("events.inquiryStatusChanged");
    case "viewing": {
      const values = { code: code(event.code) };
      switch (event.event) {
        case "scheduled":
          return t("events.viewing.scheduled", values);
        case "rescheduled":
          return t("events.viewing.rescheduled", values);
        case "reassigned":
          return t("events.viewing.reassigned", values);
        case "done":
          return t("events.viewing.done", values);
        case "noShow":
          return t("events.viewing.noShow", values);
        case "cancelled":
          return t("events.viewing.cancelled", values);
      }
      return t("events.systemUpdate");
    }
    case "offer":
      return t(`events.offer.${event.event}`, { code: code(event.code) });
    case "offerDeposit":
      return t(`events.offerDeposit.${event.event}`, { code: code(event.code) });
    case "mandate":
      return t(`events.mandate.${event.event}`, { kind: event.mandateKind ?? "other" });
    default:
      return t("events.systemUpdate");
  }
}

/**
 * The body of an audit entry. `showDeal` is set on the property timeline, where a link row
 * names its deal; on the opportunity timeline the row names its property instead.
 */
export function AuditEventBody({ event, data, showDeal }: { event: AuditEvent; data: TimelineAudit; showDeal?: boolean }) {
  const t = useTranslations("Timeline");
  const tEnum = useTranslations("Enums");
  const tInquiry = useTranslations("InquiryCard");
  const format = useFormatter();

  // As on the listing card: whole euros for a sale, cents for a monthly rent.
  const price = (value: number | null, offerType: string | null) => {
    if (value === null) return "—";
    const rent = offerType === "rent";
    const eur = format.number(value, { style: "currency", currency: "EUR", maximumFractionDigits: rent ? 2 : 0 });
    return rent ? t("perMonth", { price: eur }) : eur;
  };
  const linkStatus = (value: string) =>
    value === "subject" ? t("linkSubject") : label(tEnum, `propertyLinkStatus.${value}`, value);

  switch (event.kind) {
    case "stage":
      return <Change from={event.from} to={event.to} />;
    case "assignment":
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Change from={event.from ?? t("unassigned")} to={event.to ?? t("unassigned")} />
          {/* A handover says so (data-history rule 11); an unknown reason shows nothing. */}
          {event.reason && t.has(`assignmentReason.${event.reason}` as never) && (
            <span className="text-sm" data-testid="assignment-reason">
              · {t(`assignmentReason.${event.reason}` as never)}
            </span>
          )}
        </div>
      );
    case "opportunityStatus":
      return (
        <Change
          from={label(tEnum, `opportunityStatus.${event.from}`, event.from ?? "")}
          to={label(tEnum, `opportunityStatus.${event.to}`, event.to ?? "")}
        />
      );
    case "created":
      return (
        <div className="text-sm">
          {event.imported ? (
            <span>
              {t("importedFrom")} <strong>{event.importFile ?? t("csvFile")}</strong>
            </span>
          ) : (
            <span>{t("manuallyCreated")}</span>
          )}
        </div>
      );
    case "propertyCreated":
      // The file is in the audit row (20261109000006); rows written before it say "Imported" only.
      return event.imported && event.importFile ? (
        <div className="text-sm">
          {t("importedFrom")} <strong>{event.importFile}</strong>
        </div>
      ) : null;
    case "propertyStatus":
      return (
        <Change
          from={label(t, `propertyStatus.${event.from}`, event.from ?? "")}
          to={label(t, `propertyStatus.${event.to}`, event.to ?? "")}
        />
      );
    case "listingCreated":
      return (
        <div className="flex flex-wrap items-center gap-2">
          {event.offerType && <Badge variant="outline">{label(tEnum, `offerType.${event.offerType}`, event.offerType)}</Badge>}
          <span className="font-medium tabular-nums text-foreground">{price(event.price, event.offerType)}</span>
        </div>
      );
    case "listingPrice":
      return (
        <div className="tabular-nums">
          <Change from={price(event.from, event.offerType)} to={price(event.to, event.offerType)} />
        </div>
      );
    case "listingStatus":
      return (
        <Change
          from={label(tEnum, `listingStatus.${event.from}`, event.from ?? "")}
          to={label(tEnum, `listingStatus.${event.to}`, event.to ?? "")}
        />
      );
    case "propertyLink":
      return (
        <div className="space-y-1">
          {showDeal
            ? data.opportunity && (
                <Link href={`/opportunities/${data.opportunity.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                  {t("onDeal", { title: data.opportunity.title })}
                </Link>
              )
            : event.propertyId && (
                <Link href={`/properties/${event.propertyId}`} className="font-mono text-foreground underline-offset-2 hover:underline">
                  {code(event.code)}
                </Link>
              )}
          {event.from !== null && event.to !== null ? (
            <Change from={linkStatus(event.from)} to={linkStatus(event.to)} />
          ) : (
            <div>
              <Badge variant="outline">{linkStatus(event.from ?? event.to ?? "")}</Badge>
            </div>
          )}
          {event.reason && <p className="text-sm italic">{t("rejectedReason", { reason: event.reason })}</p>}
        </div>
      );
    case "requirement":
      return <RequirementChanges event={event} />;
    case "contactDetails":
      return <ContactDetailChanges event={event} />;
    case "contactMethod":
      return <ContactMethodChange event={event} />;
    case "inquiryDetails":
      return <InquiryDetailChanges event={event} />;
    case "inquiryStatus":
      return (
        <div className="space-y-1">
          <Change
            from={label(tInquiry, `status.${event.from}`, event.from ?? "")}
            to={label(tInquiry, `status.${event.to}`, event.to ?? "")}
          />
          {event.dismissedReason && (
            <p className="text-sm italic [overflow-wrap:anywhere]">{t("dismissedReason", { reason: event.dismissedReason })}</p>
          )}
        </div>
      );
    case "viewing":
      return (
        <div className="space-y-1">
          {showDeal
            ? data.opportunity && (
                <Link href={`/opportunities/${data.opportunity.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                  {t("onDeal", { title: data.opportunity.title })}
                </Link>
              )
            : event.propertyId && (
                <Link href={`/properties/${event.propertyId}`} className="font-mono text-foreground underline-offset-2 hover:underline">
                  {code(event.code)}
                </Link>
              )}
          {event.at && (event.event === "scheduled" || event.event === "rescheduled") && (
            <p className="text-sm tabular-nums">{format.dateTime(new Date(event.at), { dateStyle: "medium", timeStyle: "short" })}</p>
          )}
          {event.to && <p className="text-sm">{t("viewingBroker", { name: event.to })}</p>}
          {event.interest && (
            <Badge variant="outline">{t("viewingInterest", { interest: label(tEnum, `viewingInterest.${event.interest}`, event.interest) })}</Badge>
          )}
          {event.feedback && <p className="text-sm italic [overflow-wrap:anywhere]">„{event.feedback}“</p>}
          {event.reason && <p className="text-sm italic [overflow-wrap:anywhere]">{t("viewingCancelReason", { reason: event.reason })}</p>}
        </div>
      );
    case "offer":
      // The deal it is on (the property and a seller deal's timeline), and the property on a buyer deal's.
      return (
        <div className="space-y-1">
          {data.opportunity && (
            <Link href={`/opportunities/${data.opportunity.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
              {t("onDeal", { title: data.opportunity.title })}
            </Link>
          )}
          {!showDeal && event.propertyId && (
            <Link href={`/properties/${event.propertyId}`} className="block font-mono text-foreground underline-offset-2 hover:underline">
              {code(event.code)}
            </Link>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {event.side && <Badge variant="outline">{label(tEnum, `offerSide.${event.side}`, event.side)}</Badge>}
            <span className="font-medium tabular-nums text-foreground">{price(event.amount, event.offerType)}</span>
          </div>
        </div>
      );
    case "offerDeposit": {
      // A date key read as that calendar day.
      const day = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
      return (
        <div className="space-y-1">
          {data.opportunity && (
            <Link href={`/opportunities/${data.opportunity.id}`} className="font-medium text-foreground underline-offset-2 hover:underline">
              {t("onDeal", { title: data.opportunity.title })}
            </Link>
          )}
          {!showDeal && event.propertyId && (
            <Link href={`/properties/${event.propertyId}`} className="block font-mono text-foreground underline-offset-2 hover:underline">
              {code(event.code)}
            </Link>
          )}
          <p className="font-medium tabular-nums text-foreground">{price(event.depositAmount, "sale")}</p>
          {event.paidOn && <p className="text-sm">{t("depositPaidOn", { date: day(event.paidOn) })}</p>}
          {event.contractOn && <p className="text-sm">{t("depositContractOn", { date: day(event.contractOn) })}</p>}
        </div>
      );
    }
    case "mandate": {
      // A date key read as that calendar day.
      const day = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
      return (
        <div className="flex flex-wrap items-center gap-2">
          {event.offerType && <Badge variant="outline">{label(tEnum, `offerType.${event.offerType}`, event.offerType)}</Badge>}
          {event.startsOn && (
            <span className="tabular-nums text-foreground">
              {event.expiresOn
                ? t("mandatePeriod", { start: day(event.startsOn), end: day(event.expiresOn) })
                : t("mandateFrom", { start: day(event.startsOn) })}
            </span>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}
