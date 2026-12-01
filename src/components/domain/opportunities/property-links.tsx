"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Building2, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RejectForm } from "./reject-form";
import { PropertyPicker } from "@/components/domain/properties/property-picker";
import { propertyCode, propertyHeadline } from "@/components/domain/properties/property-labels";
import {
  addCandidatePropertyAction,
  removePropertyLinkAction,
  setPropertyLinkStatusAction,
  setSubjectPropertyAction,
} from "@/app/(dashboard)/opportunities/[id]/properties/actions";
import type { OpportunityPropertyWithProperty, PropertyLinkStatus } from "@/domain/opportunity-properties/types";
import { PROPERTY_LINK_STATUSES } from "@/domain/opportunity-properties/validation";
import type { ActionResult } from "@/lib/actions";
import { ScheduleViewingOnDeal, type DealViewingContext } from "@/components/domain/viewings/schedule-viewing-dialog";
import { ViewingList } from "@/components/domain/viewings/viewing-list";
import type { ActiveBroker } from "@/domain/members/types";
import type { Viewing } from "@/domain/viewings/types";
import type { OfferType } from "@/domain/listings/types";
import type { OfferWithListing } from "@/domain/offers/types";
import { OfferChain } from "@/components/domain/offers/offer-chain";

type PropertyLinksProps = {
  opportunityId: string;
  links: OpportunityPropertyWithProperty[];
  /** Scheduling a viewing per candidate link (property-deals); absent on a closed deal. */
  viewing?: DealViewingContext;
  /** The deal's viewings per property id, shown under each link. */
  viewings?: Map<string, Viewing[]>;
  /** For the broker who showed each viewing. */
  brokers?: ActiveBroker[];
  /** The offer chain per candidate link (property-deals, AD-074). */
  offers?: DealOffers;
};

export type DealOffers = {
  /** The deal's offers per property id, newest first. */
  byProperty: Map<string, OfferWithListing[]>;
  /** The listing type that fits the deal: buyer → sale, tenant → rent. */
  offerType: OfferType;
  /** The agency's today (`YYYY-MM-DD`), for "Изтекла". */
  today: string;
  /** An open deal: offers can be made and decided. */
  editable: boolean;
  /** Owners and managers correct a deposit field already set. */
  canCorrectDeposit?: boolean;
};

const initialState: ActionResult = { success: false, error: "" };

/** Candidate properties on a buyer or tenant deal, with their status (rules 5–6). */
export function PropertyLinks({ opportunityId, links, viewing, viewings, brokers = [], offers }: PropertyLinksProps) {
  const t = useTranslations("PropertyLinks");
  const enums = useTranslations("Enums");
  const [adding, setAdding] = useState(false);
  const [rejecting, setRejecting] = useState<OpportunityPropertyWithProperty | null>(null);
  const [pending, startTransition] = useTransition();

  function setStatus(link: OpportunityPropertyWithProperty, status: PropertyLinkStatus, reason: string | null = null) {
    startTransition(async () => {
      const result = await setPropertyLinkStatusAction(link.id, { status, rejected_reason: reason });
      if (!result.success) toast.error(result.error);
      else setRejecting(null);
    });
  }

  function remove(link: OpportunityPropertyWithProperty) {
    startTransition(async () => {
      const result = await removePropertyLinkAction(link.id);
      if (!result.success) toast.error(result.error);
    });
  }

  return (
    <section className="rounded-lg border bg-card" aria-labelledby="opportunity-properties">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
        <h3 id="opportunity-properties" className="flex items-center gap-2 text-sm font-semibold">
          <Building2 className="h-4 w-4 text-muted-foreground" />
          {t("title")}
        </h3>
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
          <Plus className="mr-1 h-4 w-4" />
          {t("addCandidate")}
        </Button>
      </div>

      {links.length === 0 ? (
        <p className="px-5 py-6 text-center text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y">
          {links.map((link) => {
            const code = propertyCode(link.property);
            return (
              <li key={link.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <Link href={`/properties/${link.property.id}`} className="flex flex-wrap items-center gap-2 hover:underline">
                    <span className="font-mono text-xs text-muted-foreground">{code}</span>
                    <span className="text-sm font-medium">{propertyHeadline(enums, link.property)}</span>
                    {link.property.status === "archived" && <Badge variant="outline">{t("archived")}</Badge>}
                    {link.source === "match" && <Badge variant="secondary">{enums("propertyLinkSource.match")}</Badge>}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {[link.property.area_name, link.property.settlement_name, link.property.address].filter(Boolean).join(", ")}
                  </p>
                  {link.status === "rejected" && link.rejected_reason && (
                    <p className="text-xs text-muted-foreground">{t("rejectedBecause", { reason: link.rejected_reason })}</p>
                  )}
                  <ViewingList viewings={viewings?.get(link.property.id) ?? []} brokers={brokers} />
                  {offers && link.relation === "candidate" && (
                    <OfferChain
                      opportunityId={opportunityId}
                      property={{
                        id: link.property.id,
                        code,
                        label: [code, propertyHeadline(enums, link.property), link.property.area_name ?? link.property.settlement_name]
                          .filter(Boolean)
                          .join(" · "),
                      }}
                      offers={offers.byProperty.get(link.property.id) ?? []}
                      today={offers.today}
                      editable={offers.editable && link.status !== "rejected"}
                      listing={link.open_listings.find((listing) => listing.offer_type === offers.offerType) ?? null}
                      canCorrectDeposit={offers.canCorrectDeposit}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {viewing && link.property.status === "active" && link.status !== "rejected" && (
                    <ScheduleViewingOnDeal
                      context={viewing}
                      property={{
                        id: link.property.id,
                        code,
                        label: [code, propertyHeadline(enums, link.property), link.property.area_name ?? link.property.settlement_name]
                          .filter(Boolean)
                          .join(" · "),
                      }}
                    />
                  )}
                  <Select
                    value={link.status ?? "candidate"}
                    disabled={pending}
                    onValueChange={(value) => {
                      const status = value as PropertyLinkStatus;
                      if (status === link.status) return;
                      if (status === "rejected") setRejecting(link);
                      else setStatus(link, status);
                    }}
                  >
                    <SelectTrigger className="h-8 w-36" aria-label={t("statusOf", { code })}>
                      <SelectValue>{(value: string) => enums(`propertyLinkStatus.${value}` as never)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PROPERTY_LINK_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {enums(`propertyLinkStatus.${status}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={pending}
                    onClick={() => remove(link)}
                    aria-label={t("removeLink", { code })}
                    title={t("remove")}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("addCandidate")}</DialogTitle>
          </DialogHeader>
          {adding && (
            <AddCandidateForm
              opportunityId={opportunityId}
              linkedIds={links.map((link) => link.property.id)}
              onDone={() => setAdding(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={rejecting !== null} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent className="sm:max-w-md">
          {rejecting && (
            <RejectForm
              code={propertyCode(rejecting.property)}
              pending={pending}
              onCancel={() => setRejecting(null)}
              onReject={(reason) => setStatus(rejecting, "rejected", reason)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** The one subject property of a seller or landlord deal: pick one, or create it (rule 5). */
export function SubjectProperty({ opportunityId, links }: PropertyLinksProps) {
  const t = useTranslations("PropertyLinks");
  const enums = useTranslations("Enums");
  const [choosing, setChoosing] = useState(false);
  const [pending, startTransition] = useTransition();
  const subject = links.find((link) => link.relation === "subject");

  function remove(link: OpportunityPropertyWithProperty) {
    startTransition(async () => {
      const result = await removePropertyLinkAction(link.id);
      if (!result.success) toast.error(result.error);
    });
  }

  return (
    <section className="rounded-lg border bg-card" aria-labelledby="opportunity-subject">
      <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
        <h3 id="opportunity-subject" className="flex items-center gap-2 text-sm font-semibold">
          <Building2 className="h-4 w-4 text-muted-foreground" />
          {t("subjectTitle")}
        </h3>
      </div>

      {subject ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <Link href={`/properties/${subject.property.id}`} className="flex flex-wrap items-center gap-2 hover:underline">
              <span className="font-mono text-xs text-muted-foreground">{propertyCode(subject.property)}</span>
              <span className="text-sm font-medium">{propertyHeadline(enums, subject.property)}</span>
              {subject.property.status === "archived" && <Badge variant="outline">{t("archived")}</Badge>}
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {[subject.property.area_name, subject.property.settlement_name, subject.property.address].filter(Boolean).join(", ")}
            </p>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8"
            disabled={pending}
            onClick={() => remove(subject)}
            aria-label={t("removeSubject", { code: propertyCode(subject.property) })}
            title={t("remove")}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <div className="space-y-3 px-5 py-4 text-center">
          <p className="text-sm text-muted-foreground">{t("subjectEmpty")}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>
              {t("chooseProperty")}
            </Button>
            <Button size="sm" render={<Link href={`/properties/new?opportunity=${opportunityId}`} />} nativeButton={false}>
              <Plus className="mr-1 h-4 w-4" />
              {t("createProperty")}
            </Button>
          </div>
        </div>
      )}

      <Dialog open={choosing} onOpenChange={setChoosing}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("chooseProperty")}</DialogTitle>
          </DialogHeader>
          {choosing && (
            <AddCandidateForm
              opportunityId={opportunityId}
              linkedIds={[]}
              action={setSubjectPropertyAction}
              onDone={() => setChoosing(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Picks a property and links it: as a candidate, or with `action` as the subject. */
function AddCandidateForm({
  opportunityId,
  linkedIds,
  action = addCandidatePropertyAction,
  onDone,
}: {
  opportunityId: string;
  linkedIds: string[];
  action?: typeof addCandidatePropertyAction;
  onDone: () => void;
}) {
  const t = useTranslations("PropertyLinks");
  const [state, formAction, pending] = useActionState(action.bind(null, opportunityId), initialState);

  useEffect(() => {
    if (state.success) onDone();
  }, [state, onDone]);

  const propertyError = !state.success ? state.fieldErrors?.property_id?.[0] : undefined;
  const formError = !state.success && state.error && !state.fieldErrors ? state.error : undefined;

  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="candidate-property">{t("property")}</Label>
        <PropertyPicker id="candidate-property" name="property_id" excludeIds={linkedIds} required invalid={!!propertyError} />
        {propertyError && <p className="text-xs text-destructive">{propertyError}</p>}
      </div>
      {formError && (
        <p className="text-sm text-destructive" role="alert">
          {formError}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? t("saving") : t("add")}
      </Button>
    </form>
  );
}
