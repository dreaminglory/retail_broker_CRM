"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { HandCoins } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { offerRows, offersByDeal } from "@/domain/offers/chain";
import type { Offer, OfferOnProperty } from "@/domain/offers/types";
import { OfferLine } from "./offer-chain";

/**
 * "Оферта € 228 000": a property's latest pending or accepted offer on a deal (deal.png,
 * property-detail.png). The soft highlight tint, since the status colours are for the follow-up
 * loop only (docs/design).
 */
export function OfferChip({ offer }: { offer: Pick<Offer, "amount"> & { offer_type: string } }) {
  const t = useTranslations("Offers");
  const format = useFormatter();
  const amount = format.number(offer.amount, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  return (
    <Badge variant="secondary" className="border-transparent bg-highlight text-ink">
      {t("chip", { amount: offer.offer_type === "rent" ? t("perMonth", { amount }) : amount })}
    </Badge>
  );
}

/**
 * A property's offers, read-only and grouped by the buyer or tenant deal they are on: on the
 * property page and the seller or landlord deal (FR-OFF-05). They are made and decided on the deal.
 */
export function OffersReadonly({ offers, today }: { offers: OfferOnProperty[]; today: string }) {
  const t = useTranslations("Offers");
  if (offers.length === 0) return null;

  return (
    <section className="rounded-lg border bg-card" aria-labelledby="property-offers">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <HandCoins className="h-4 w-4 text-muted-foreground" aria-hidden />
        <h2 id="property-offers" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("sectionTitle")}
        </h2>
      </div>
      <ul className="divide-y">
        {[...offersByDeal(offers)].map(([dealId, list]) => (
          <li key={dealId} className="space-y-1.5 px-4 py-3">
            <Link href={`/opportunities/${dealId}`} className="text-sm font-medium hover:underline">
              {list[0].deal_title}
            </Link>
            <ul className="space-y-1.5" aria-label={t("onDeal", { title: list[0].deal_title })}>
              {offerRows(list, today).map((row) => (
                <OfferLine key={row.offer.id} row={{ ...row, actionable: false }} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
