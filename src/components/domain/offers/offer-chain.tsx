"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Undo2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { decideOfferAction } from "@/app/(dashboard)/opportunities/[id]/offers/actions";
import { offerRows, pendingOffer, type OfferRow } from "@/domain/offers/chain";
import type { OfferDecision, OfferStatus, OfferWithListing } from "@/domain/offers/types";
import { cn } from "@/lib/utils";
import { OfferDialog, type OfferDialogProperty } from "./offer-dialog";
import { DepositDialog } from "./deposit-dialog";

type OfferChainProps = {
  opportunityId: string;
  property: OfferDialogProperty;
  /** The link's offers, newest first. */
  offers: OfferWithListing[];
  /** The agency's today, for "Изтекла". */
  today: string;
  /** Making and deciding offers: an open deal and a link it hasn't rejected. Read-only otherwise. */
  editable: boolean;
  /** The open listing that fits the deal, for a new offer; null: no offer can be made. */
  listing: { price: number; offer_type: "sale" | "rent" } | null;
  /** Owners and managers correct a deposit field already set (AD-074). */
  canCorrectDeposit?: boolean;
};

const STATUS_VARIANT: Record<OfferStatus, "default" | "secondary" | "outline" | "destructive"> = {
  pending: "default",
  accepted: "secondary",
  countered: "outline",
  rejected: "outline",
  withdrawn: "outline",
};

/** One link's offer chain on the buyer or tenant deal, with the actions on its pending offer (FR-OFF-01…03). */
export function OfferChain({ opportunityId, property, offers, today, editable, listing, canCorrectDeposit = false }: OfferChainProps) {
  const t = useTranslations("Offers");
  const router = useRouter();
  const [confirming, setConfirming] = useState<{ offerId: string; decision: OfferDecision } | null>(null);
  const [pending, startTransition] = useTransition();
  const rows = offerRows(offers, today);
  const open = pendingOffer(offers);
  // An accepted offer is the agreed price: a new chain starts only after a rejection or withdrawal.
  const agreed = offers.some((offer) => offer.status === "accepted");

  function decide(offerId: string, decision: OfferDecision) {
    startTransition(async () => {
      const result = await decideOfferAction({ offer_id: offerId, decision });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(t(`decided.${decision}`));
      setConfirming(null);
      router.refresh();
    });
  }

  if (rows.length === 0 && !(editable && listing)) return null;

  return (
    <div className="mt-2 space-y-1.5">
      {rows.length > 0 && (
        <ul className="space-y-1.5" aria-label={t("listLabel", { code: property.code })}>
          {rows.map((row) => (
            <OfferLine key={row.offer.id} row={row}>
              {editable && row.actionable && (
                <div className="flex flex-wrap gap-1 pt-1">
                  <OfferDialog
                    opportunityId={opportunityId}
                    property={property}
                    listingPrice={row.offer.listing_price || null}
                    offerType={row.offer.offer_type}
                    counterTo={{ id: row.offer.id, side: row.offer.side }}
                    today={today}
                  />
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirming({ offerId: row.offer.id, decision: "accepted" })}>
                    <Check className="mr-1 h-4 w-4" />
                    {t("accept")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming({ offerId: row.offer.id, decision: "rejected" })}>
                    <X className="mr-1 h-4 w-4" />
                    {t("reject")}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirming({ offerId: row.offer.id, decision: "withdrawn" })}>
                    <Undo2 className="mr-1 h-4 w-4" />
                    {t("withdraw")}
                  </Button>
                </div>
              )}
              {editable && row.offer.status === "accepted" && row.offer.offer_type === "sale" && (
                <div className="pt-1">
                  <DepositDialog offer={row.offer} label={property.label} today={today} canCorrect={canCorrectDeposit} />
                </div>
              )}
            </OfferLine>
          ))}
        </ul>
      )}

      {editable && listing && !open && !agreed && (
        <OfferDialog opportunityId={opportunityId} property={property} listingPrice={listing.price} offerType={listing.offer_type} today={today} />
      )}

      <AlertDialog open={!!confirming} onOpenChange={(value) => !value && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirming && t(`confirm.${confirming.decision}.title`)}</AlertDialogTitle>
            <AlertDialogDescription>{confirming && t(`confirm.${confirming.decision}.description`)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={() => confirming && decide(confirming.offerId, confirming.decision)}>
              {confirming && t(`confirm.${confirming.decision}.action`)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** One offer: who, how much against the asking price, until when, on what terms, and its status. */
export function OfferLine({ row, children }: { row: OfferRow; children?: React.ReactNode }) {
  const t = useTranslations("Offers");
  const enums = useTranslations("Enums");
  const format = useFormatter();
  const { offer } = row;
  const eur = (value: number) => format.number(value, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  // A date key (YYYY-MM-DD) as "28 ноември", read as that calendar day.
  const day = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" });
  const signed = (value: number) => format.number(value, { style: "currency", currency: "EUR", maximumFractionDigits: 0, signDisplay: "exceptZero" });

  return (
    <li className={cn("rounded-md border px-3 py-2 text-xs", row.actionable ? "border-primary/40 bg-primary/5" : "border-border")}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-muted-foreground">{enums(`offerSide.${offer.side}`)}</span>
        <span className="text-sm font-semibold tabular-nums text-foreground">
          {offer.offer_type === "rent" ? t("perMonth", { amount: eur(offer.amount) }) : eur(offer.amount)}
        </span>
        {row.difference !== null && row.difference !== 0 && (
          <span className="tabular-nums text-muted-foreground">
            {t("difference", { amount: signed(row.difference), percent: format.number((row.differencePercent ?? 0) / 100, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" }) })}
          </span>
        )}
        {row.expired ? (
          <Badge variant="destructive">{t("expired")}</Badge>
        ) : (
          <Badge variant={STATUS_VARIANT[offer.status]}>{enums(`offerStatus.${offer.status}`)}</Badge>
        )}
        {offer.valid_until && offer.status === "pending" && !row.expired && (
          <span className="text-muted-foreground">
            {t("validUntilDate", { date: format.dateTime(new Date(`${offer.valid_until}T12:00:00Z`), { day: "numeric", month: "long", timeZone: "UTC" }) })}
          </span>
        )}
      </div>
      {offer.conditions && <p className="mt-0.5 text-foreground [overflow-wrap:anywhere]">{offer.conditions}</p>}
      {offer.deposit_amount !== null && offer.deposit_paid_on && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant="secondary" className="border-transparent bg-highlight text-ink">
            {t("deposit.chip", { amount: eur(offer.deposit_amount) })}
          </Badge>
          <span className="text-muted-foreground">{t("deposit.paidOnDate", { date: day(offer.deposit_paid_on) })}</span>
          <span className="text-muted-foreground">
            {offer.preliminary_contract_on ? t("deposit.contractOnDate", { date: day(offer.preliminary_contract_on) }) : t("deposit.noContract")}
          </span>
        </p>
      )}
      {children}
    </li>
  );
}
