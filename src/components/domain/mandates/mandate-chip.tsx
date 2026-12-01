"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { Mandate } from "@/domain/mandates/types";
import type { OfferType } from "@/domain/listings/types";

type ChipMandate = Pick<Mandate, "id" | "kind" | "expires_on"> & { offer_type: OfferType };

/**
 * "ексклузивен до 20 фев" beside the listing in the property header (FR-MAN-04,
 * property-detail.png): the open mandates, sale first. When both listings have one, each names
 * its listing.
 */
export function MandateChips({ mandates }: { mandates: ChipMandate[] }) {
  const t = useTranslations("Mandates");
  const enums = useTranslations("Enums");
  const format = useFormatter();
  if (mandates.length === 0) return null;

  // A date key read as that calendar day. A long month: Bulgarian ICU writes a short one as digits
  // ("20.02"), the design reads "20 фев" (as ViewingChip).
  const day = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <>
      {mandates.map((mandate) => {
        const chip = mandate.expires_on
          ? t("chipUntil", { kind: mandate.kind, date: day(mandate.expires_on) })
          : t("chip", { kind: mandate.kind });
        return (
          <span key={mandate.id} className="text-xs text-muted-foreground" data-testid="mandate-chip">
            {mandates.length > 1 ? t("chipWithType", { type: enums(`offerType.${mandate.offer_type}`), chip }) : chip}
          </span>
        );
      })}
    </>
  );
}
