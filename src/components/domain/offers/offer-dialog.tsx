"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { HandCoins, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { makeOfferAction } from "@/app/(dashboard)/opportunities/[id]/offers/actions";
import type { OfferSide } from "@/domain/offers/types";
import type { OfferType } from "@/domain/listings/types";
import { OFFER_CONDITIONS_MAX } from "@/domain/offers/validation";
import type { ActionResult } from "@/lib/actions";

export type OfferDialogProperty = {
  id: string;
  /** "#1042", for the trigger's label. */
  code: string;
  /** "#1042 · 3-стаен · Козяк", under the dialog title. */
  label: string;
};

type OfferDialogProps = {
  opportunityId: string;
  property: OfferDialogProperty;
  /** The asking price shown as a hint; for rent the monthly rent. */
  listingPrice: number | null;
  offerType: OfferType;
  /** Countering this pending offer; absent for a new offer (the client's). */
  counterTo?: { id: string; side: OfferSide };
  /** The agency's today, the earliest "valid until". */
  today: string;
};

const initialState: ActionResult<{ id: string }> = { success: false, error: "" };

/** A new offer or a counter-offer on a buyer or tenant deal's property (FR-OFF-01, FR-OFF-02). */
export function OfferDialog(props: OfferDialogProps) {
  const t = useTranslations("Offers");
  const [open, setOpen] = useState(false);
  const counter = !!props.counterTo;
  const Icon = counter ? Repeat : HandCoins;

  return (
    <>
      <Button
        size="sm"
        variant={counter ? "outline" : "ghost"}
        onClick={() => setOpen(true)}
        aria-label={counter ? t("counterFor", { code: props.property.code }) : t("newFor", { code: props.property.code })}
      >
        <Icon className="mr-1 h-4 w-4" />
        {counter ? t("counter") : t("new")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {counter ? t("counterTitle", { side: props.counterTo!.side === "client" ? "owner" : "client" }) : t("newTitle")}
            </DialogTitle>
            <DialogDescription>{props.property.label}</DialogDescription>
          </DialogHeader>
          {open && <OfferForm {...props} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function OfferForm({ opportunityId, property, listingPrice, offerType, counterTo, today, onDone }: OfferDialogProps & { onDone: () => void }) {
  const t = useTranslations("Offers");
  const format = useFormatter();
  const router = useRouter();
  const [state, formAction, pending] = useActionState(makeOfferAction, initialState);

  useEffect(() => {
    if (!state.success) return;
    toast.success(counterTo ? t("countered") : t("made"));
    onDone();
    router.refresh();
  }, [state, onDone, router, t, counterTo]);

  useEffect(() => {
    if (!state.success && state.error && !state.fieldErrors) toast.error(state.error);
  }, [state]);

  const fieldErrors = !state.success ? state.fieldErrors : undefined;
  const asking =
    listingPrice !== null ? format.number(listingPrice, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }) : null;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="opportunity_id" value={opportunityId} />
      <input type="hidden" name="property_id" value={property.id} />
      {counterTo && <input type="hidden" name="parent_id" value={counterTo.id} />}

      <div className="space-y-1.5">
        <Label htmlFor="offer-amount">
          {offerType === "rent" ? t("amountRent") : t("amount")} <span className="text-destructive">*</span>
        </Label>
        <Input
          id="offer-amount"
          name="amount"
          inputMode="decimal"
          autoComplete="off"
          required
          aria-invalid={!!fieldErrors?.amount}
          aria-describedby={asking ? "offer-amount-hint" : undefined}
        />
        {asking && (
          <p id="offer-amount-hint" className="text-xs text-muted-foreground">
            {t("askingHint", { price: asking })}
          </p>
        )}
        {fieldErrors?.amount && <p className="text-xs text-destructive">{fieldErrors.amount[0]}</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="offer-valid-until">{t("validUntil")}</Label>
        <DateTimePicker
          id="offer-valid-until"
          name="valid_until"
          mode="date"
          min={today}
          placeholder={t("validUntilNone")}
          aria-invalid={!!fieldErrors?.valid_until}
        />
        {fieldErrors?.valid_until && <p className="text-xs text-destructive">{fieldErrors.valid_until[0]}</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="offer-conditions">{t("conditions")}</Label>
        <Textarea
          id="offer-conditions"
          name="conditions"
          rows={3}
          maxLength={OFFER_CONDITIONS_MAX}
          placeholder={t("conditionsPlaceholder")}
          aria-invalid={!!fieldErrors?.conditions}
        />
        {fieldErrors?.conditions && <p className="text-xs text-destructive">{fieldErrors.conditions[0]}</p>}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? t("saving") : counterTo ? t("submitCounter") : t("submitNew")}
        </Button>
      </DialogFooter>
    </form>
  );
}
