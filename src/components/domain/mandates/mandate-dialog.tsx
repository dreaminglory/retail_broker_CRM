"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { saveMandateAction } from "@/app/(dashboard)/properties/[id]/mandates/actions";
import type { Mandate, MandateKind } from "@/domain/mandates/types";
import { MANDATE_KINDS, MANDATE_NOTES_MAX } from "@/domain/mandates/validation";
import type { ActionResult } from "@/lib/actions";

export type MandateDialogMode = "add" | "edit" | "renew";

/** An open party of the property: who the contract can be signed with (D4). */
export type MandateParty = { contactId: string; name: string };

type MandateDialogProps = {
  mode: MandateDialogMode;
  listingId: string;
  /** "Продажба · € 235 000", under the title. */
  listingLabel: string;
  /** The open mandate, for an edit or a renewal. */
  mandate: Pick<Mandate, "id" | "kind" | "starts_on" | "expires_on" | "signed_with" | "notes"> | null;
  parties: MandateParty[];
  /** The agency's today: a new contract's default start. */
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const initialState: ActionResult<{ id: string }> = { success: false, error: "" };

const NOBODY = "__nobody";

/** Adds, edits or renews the contract on one listing (FR-MAN-01, FR-MAN-02). */
export function MandateDialog(props: MandateDialogProps) {
  const t = useTranslations("Mandates.dialog");
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t(`${props.mode}Title`)}</DialogTitle>
          <DialogDescription>{props.mode === "renew" ? `${props.listingLabel} · ${t("renewHint")}` : props.listingLabel}</DialogDescription>
        </DialogHeader>
        {props.open && <MandateForm {...props} onDone={() => props.onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/** The form's starting values: the open mandate's for an edit; a renewal starts when it expires. */
function initialValues({ mode, mandate, parties, today }: MandateDialogProps) {
  const onlyParty = parties.length === 1 ? parties[0].contactId : "";
  if (mode === "edit" && mandate) {
    return { kind: mandate.kind, startsOn: mandate.starts_on, expiresOn: mandate.expires_on ?? "", signedWith: mandate.signed_with ?? "", notes: mandate.notes ?? "" };
  }
  if (mode === "renew" && mandate) {
    // Keep the party only while it is still an open one.
    const signedWith = mandate.signed_with && parties.some((p) => p.contactId === mandate.signed_with) ? mandate.signed_with : onlyParty;
    return { kind: mandate.kind, startsOn: mandate.expires_on ?? today, expiresOn: "", signedWith, notes: "" };
  }
  return { kind: "exclusive" as MandateKind, startsOn: today, expiresOn: "", signedWith: onlyParty, notes: "" };
}

function MandateForm(props: MandateDialogProps & { onDone: () => void }) {
  const { mode, listingId, mandate, parties, onDone } = props;
  const t = useTranslations("Mandates");
  const router = useRouter();
  const [state, formAction, pending] = useActionState(saveMandateAction, initialState);
  const [initial] = useState(() => initialValues(props));
  const [kind, setKind] = useState<MandateKind>(initial.kind);
  const [startsOn, setStartsOn] = useState(initial.startsOn);
  const [signedWith, setSignedWith] = useState(initial.signedWith);

  useEffect(() => {
    if (!state.success) return;
    toast.success(t("saved"));
    onDone();
    router.refresh();
  }, [state, onDone, router, t]);

  useEffect(() => {
    if (!state.success && state.error && !state.fieldErrors) toast.error(state.error);
  }, [state]);

  const fieldErrors = !state.success ? state.fieldErrors : undefined;
  const partyName = (id: string) => parties.find((party) => party.contactId === id)?.name ?? t("dialog.nobody");

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="listing_id" value={listingId} />
      {mandate && mode !== "add" && <input type="hidden" name="mandate_id" value={mandate.id} />}
      <input type="hidden" name="renew" value={mode === "renew" ? "true" : "false"} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="signed_with" value={signedWith} />

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">{t("dialog.kind")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {MANDATE_KINDS.map((value) => (
            <Button
              key={value}
              type="button"
              variant={kind === value ? "default" : "outline"}
              aria-pressed={kind === value}
              className="h-11 sm:h-9"
              onClick={() => setKind(value)}
            >
              {t(`kinds.${value}`)}
            </Button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mandate-starts-on">
            {t("dialog.startsOn")} <span className="text-destructive">*</span>
          </Label>
          <DateTimePicker
            id="mandate-starts-on"
            name="starts_on"
            mode="date"
            required
            value={startsOn}
            onChange={setStartsOn}
            aria-invalid={!!fieldErrors?.starts_on}
          />
          {fieldErrors?.starts_on && <p className="text-xs text-destructive">{fieldErrors.starts_on[0]}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mandate-expires-on">
            {t("dialog.expiresOn")} {kind === "exclusive" && <span className="text-destructive">*</span>}
          </Label>
          <DateTimePicker
            id="mandate-expires-on"
            name="expires_on"
            mode="date"
            required={kind === "exclusive"}
            min={startsOn || undefined}
            placeholder={kind === "exclusive" ? undefined : t("dialog.expiresOptional")}
            defaultValue={initial.expiresOn}
            aria-invalid={!!fieldErrors?.expires_on}
          />
          {fieldErrors?.expires_on && <p className="text-xs text-destructive">{fieldErrors.expires_on[0]}</p>}
        </div>
      </div>
      {kind === "exclusive" && <p className="text-xs text-muted-foreground">{t("reminder")}</p>}

      <div className="space-y-1.5">
        <Label htmlFor="mandate-signed-with">{t("dialog.signedWith")}</Label>
        <Select value={signedWith || NOBODY} onValueChange={(value) => setSignedWith(value && value !== NOBODY ? (value as string) : "")}>
          <SelectTrigger id="mandate-signed-with" className="w-full">
            <SelectValue>{(value: string) => (value === NOBODY ? t("dialog.nobody") : partyName(value))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NOBODY}>{t("dialog.nobody")}</SelectItem>
            {parties.map((party) => (
              <SelectItem key={party.contactId} value={party.contactId}>
                {party.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="mandate-notes">{t("dialog.notes")}</Label>
        <Textarea id="mandate-notes" name="notes" rows={2} maxLength={MANDATE_NOTES_MAX} defaultValue={initial.notes} aria-invalid={!!fieldErrors?.notes} />
        {fieldErrors?.notes && <p className="text-xs text-destructive">{fieldErrors.notes[0]}</p>}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t("dialog.cancel")}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? t("dialog.saving") : t("dialog.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
