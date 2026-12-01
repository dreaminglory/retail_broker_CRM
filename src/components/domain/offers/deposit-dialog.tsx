"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { recordDepositAction } from "@/app/(dashboard)/opportunities/[id]/offers/actions";
import type { Offer } from "@/domain/offers/types";
import type { ActionResult } from "@/lib/actions";

type DepositDialogProps = {
  offer: Pick<Offer, "id" | "deposit_amount" | "deposit_paid_on" | "preliminary_contract_on">;
  /** "#1042 · 2-стаен · Козяк", under the title. */
  label: string;
  /** The agency's today: the latest paid date, the default for a new deposit. */
  today: string;
  /** Owners and managers correct a field already set; a broker sets each one once (AD-074). */
  canCorrect: boolean;
};

const initialState: ActionResult = { success: false, error: "" };

/** Records the deposit on an accepted sale offer, and later its preliminary contract date (FR-OFF-04). */
export function DepositDialog(props: DepositDialogProps) {
  const t = useTranslations("Offers");
  const [open, setOpen] = useState(false);
  const recorded = props.offer.deposit_amount !== null;
  // Nothing left for a broker once both dates are in.
  if (recorded && props.offer.preliminary_contract_on && !props.canCorrect) return null;

  return (
    <>
      <Button size="sm" variant={recorded ? "ghost" : "outline"} onClick={() => setOpen(true)}>
        <Banknote className="mr-1 h-4 w-4" />
        {recorded ? (props.offer.preliminary_contract_on ? t("deposit.edit") : t("deposit.addContract")) : t("deposit.record")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("deposit.title")}</DialogTitle>
            <DialogDescription>{props.label}</DialogDescription>
          </DialogHeader>
          {open && <DepositForm {...props} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DepositForm({ offer, today, canCorrect, onDone }: DepositDialogProps & { onDone: () => void }) {
  const t = useTranslations("Offers");
  const format = useFormatter();
  const router = useRouter();
  const [state, formAction, pending] = useActionState(recordDepositAction, initialState);
  // A date key read as that calendar day, for a field shown but not edited.
  const day = (key: string) => format.dateTime(new Date(`${key}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  // A field a broker already set is shown, not edited (the database refuses the change too).
  const locked = (value: unknown) => value !== null && !canCorrect;

  useEffect(() => {
    if (!state.success) return;
    toast.success(t("deposit.saved"));
    onDone();
    router.refresh();
  }, [state, onDone, router, t]);

  useEffect(() => {
    if (!state.success && state.error && !state.fieldErrors) toast.error(state.error);
  }, [state]);

  const fieldErrors = !state.success ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="offer_id" value={offer.id} />

      <div className="space-y-1.5">
        <Label htmlFor="deposit-amount">
          {t("deposit.amount")} <span className="text-destructive">*</span>
        </Label>
        <Input
          id="deposit-amount"
          name="deposit_amount"
          inputMode="decimal"
          autoComplete="off"
          required
          readOnly={locked(offer.deposit_amount)}
          className={locked(offer.deposit_amount) ? "bg-muted text-muted-foreground" : undefined}
          defaultValue={offer.deposit_amount ?? ""}
          aria-invalid={!!fieldErrors?.deposit_amount}
        />
        {fieldErrors?.deposit_amount && <p className="text-xs text-destructive">{fieldErrors.deposit_amount[0]}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="deposit-paid-on">
            {t("deposit.paidOn")} <span className="text-destructive">*</span>
          </Label>
          {locked(offer.deposit_paid_on) ? (
            <>
              <input type="hidden" name="deposit_paid_on" value={offer.deposit_paid_on ?? ""} />
              <Input id="deposit-paid-on" readOnly className="bg-muted text-muted-foreground" value={day(offer.deposit_paid_on!)} />
            </>
          ) : (
            <DateTimePicker
              id="deposit-paid-on"
              name="deposit_paid_on"
              mode="date"
              max={today}
              required
              defaultValue={offer.deposit_paid_on ?? today}
              aria-invalid={!!fieldErrors?.deposit_paid_on}
            />
          )}
          {fieldErrors?.deposit_paid_on && <p className="text-xs text-destructive">{fieldErrors.deposit_paid_on[0]}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="deposit-contract-on">{t("deposit.contractOn")}</Label>
          {locked(offer.preliminary_contract_on) ? (
            <>
              <input type="hidden" name="preliminary_contract_on" value={offer.preliminary_contract_on ?? ""} />
              <Input id="deposit-contract-on" readOnly className="bg-muted text-muted-foreground" value={day(offer.preliminary_contract_on!)} />
            </>
          ) : (
            <DateTimePicker
              id="deposit-contract-on"
              name="preliminary_contract_on"
              mode="date"
              placeholder={t("deposit.contractLater")}
              defaultValue={offer.preliminary_contract_on ?? ""}
              aria-invalid={!!fieldErrors?.preliminary_contract_on}
            />
          )}
          {fieldErrors?.preliminary_contract_on && <p className="text-xs text-destructive">{fieldErrors.preliminary_contract_on[0]}</p>}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? t("saving") : t("deposit.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}
