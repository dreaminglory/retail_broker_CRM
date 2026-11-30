"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FilePen, Plus } from "lucide-react";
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
import { endMandateAction } from "@/app/(dashboard)/properties/[id]/mandates/actions";
import type { Listing } from "@/domain/listings/types";
import type { ListingMandates } from "@/domain/mandates/summary";
import type { MandateWithListing } from "@/domain/mandates/types";
import { MandateDialog, type MandateDialogMode, type MandateParty } from "./mandate-dialog";

type Group = ListingMandates & { listing: Pick<Listing, "id" | "offer_type" | "status" | "price"> };

type MandateSectionProps = {
  /** Each open listing with its current mandate and history (`mandatesByListing`). */
  groups: Group[];
  parties: MandateParty[];
  /** The agency's today. */
  today: string;
  /** An archived property shows its contracts read-only (it has no open listing anyway). */
  readOnly?: boolean;
};

/**
 * The Договор section (FR-MAN-01…04): per open listing, its current contract with Промени,
 * Поднови and Прекрати, or Добави; past contracts below.
 */
export function MandateSection({ groups, parties, today, readOnly }: MandateSectionProps) {
  const t = useTranslations("Mandates");
  const enums = useTranslations("Enums");
  const format = useFormatter();
  const router = useRouter();
  const [dialog, setDialog] = useState<{ mode: MandateDialogMode; group: Group } | null>(null);
  const [ending, setEnding] = useState<MandateWithListing | null>(null);
  const [pending, startTransition] = useTransition();

  if (groups.length === 0) return null;

  // A date key read as that calendar day.
  const day = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const eur = (value: number) => format.number(Number(value), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const listingLabel = (group: Group) => `${enums(`offerType.${group.listing.offer_type}`)} · ${eur(group.listing.price)}`;
  const period = (mandate: MandateWithListing) =>
    mandate.expires_on ? t("period", { start: day(mandate.starts_on), end: day(mandate.expires_on) }) : t("from", { start: day(mandate.starts_on) });

  function end(mandate: MandateWithListing) {
    startTransition(async () => {
      const result = await endMandateAction(mandate.id);
      if (!result.success) toast.error(result.error);
      else {
        toast.success(t("ended"));
        router.refresh();
      }
      setEnding(null);
    });
  }

  function terms(mandate: MandateWithListing) {
    return (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={mandate.kind === "exclusive" ? "default" : "secondary"}>{t(`kinds.${mandate.kind}`)}</Badge>
          <span className="text-sm tabular-nums">{period(mandate)}</span>
        </div>
        {mandate.signed_with_name && <p className="text-xs text-muted-foreground">{t("signedWith", { name: mandate.signed_with_name })}</p>}
        {mandate.notes && <p className="whitespace-pre-line text-xs text-muted-foreground [overflow-wrap:anywhere]">{mandate.notes}</p>}
      </>
    );
  }

  return (
    <section className="rounded-lg border bg-card" aria-labelledby="property-mandates">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <FilePen className="h-4 w-4 text-muted-foreground" aria-hidden />
        <h2 id="property-mandates" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {t("sectionTitle")}
        </h2>
      </div>

      <ul className="divide-y">
        {groups.map((group) => (
          <li key={group.listing.id} className="space-y-2 px-4 py-3" data-testid="mandate-group">
            <p className="text-sm font-medium">{enums(`offerType.${group.listing.offer_type}`)}</p>
            {group.current ? (
              <>
                {terms(group.current)}
                {group.current.expires_on && <p className="text-xs text-muted-foreground">{t("reminder")}</p>}
                {!readOnly && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setDialog({ mode: "edit", group })} disabled={pending}>
                      {t("edit")}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDialog({ mode: "renew", group })} disabled={pending}>
                      {t("renew")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEnding(group.current)} disabled={pending}>
                      {t("end")}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{t("none")}</p>
                {!readOnly && (
                  <Button size="sm" variant="outline" onClick={() => setDialog({ mode: "add", group })}>
                    <Plus className="mr-1 h-4 w-4" />
                    {t("add")}
                  </Button>
                )}
              </div>
            )}

            {group.past.length > 0 && (
              <details>
                <summary className="cursor-pointer text-xs text-muted-foreground">{t("past", { count: group.past.length })}</summary>
                <ul className="mt-2 space-y-2 opacity-75">
                  {group.past.map((mandate) => (
                    <li key={mandate.id} className="space-y-1">
                      {terms(mandate)}
                      {mandate.ended_on && <p className="text-xs text-muted-foreground">{t("endedOn", { date: day(mandate.ended_on) })}</p>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>

      {dialog && (
        <MandateDialog
          key={`${dialog.mode}-${dialog.group.listing.id}`}
          mode={dialog.mode}
          listingId={dialog.group.listing.id}
          listingLabel={listingLabel(dialog.group)}
          mandate={dialog.group.current}
          parties={parties}
          today={today}
          open
          onOpenChange={(open) => !open && setDialog(null)}
        />
      )}

      <AlertDialog open={!!ending} onOpenChange={(open) => !open && setEnding(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmEnd.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmEnd.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("confirmEnd.cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={() => ending && end(ending)}>
              {t("confirmEnd.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
