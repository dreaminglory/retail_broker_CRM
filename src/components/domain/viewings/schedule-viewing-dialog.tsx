"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BrokerSelect } from "@/components/domain/members/broker-select";
import { scheduleViewingAction } from "@/app/(dashboard)/opportunities/[id]/viewings/actions";
import type { ActiveBroker } from "@/domain/members/types";
import type { ContactOption } from "@/domain/viewings/repository";
import { VIEWING_DEFAULT_DURATION } from "@/domain/viewings/validation";
import type { ActionResult } from "@/lib/actions";
import { cn } from "@/lib/utils";
import { chosenAttendees, ownerChoices } from "./attendees";

/** The durations the dialog offers, in minutes; the database allows 15–240. */
const DURATIONS = [30, 45, 60, 90, 120] as const;

export type ViewingDealOption = { id: string; title: string };

export type ScheduleViewingDialogProps = {
  property: {
    id: string;
    /** "#1042", for the default title. */
    code: string;
    /** "Имот #1042 · Козяк · 95 м²", under the dialog title. */
    label: string;
  };
  /** The deals to choose from; one is preselected. Empty: nothing to schedule on yet. */
  deals: ViewingDealOption[];
  brokers: ActiveBroker[];
  /** The broker preselected: usually the current user. */
  defaultBrokerId: string | null;
  /** Each deal's contacts, offered as clients and preselected. */
  clients: Record<string, ContactOption[]>;
  /** The property's owners, offered unselected. */
  owners: ContactOption[];
  /** A small outline button by default; `ghost` for a row action. */
  triggerVariant?: "outline" | "ghost";
};

const initialState: ActionResult<{ id: string }> = { success: false, error: "" };

/** What the deal page knows for scheduling on any of its properties (links and match rows). */
export type DealViewingContext = {
  deal: ViewingDealOption;
  brokers: ActiveBroker[];
  defaultBrokerId: string | null;
  /** The deal's contacts. */
  clients: ContactOption[];
  /** Owners per property id. */
  owners: Record<string, ContactOption[]>;
};

/** The dialog on one property of a deal: the deal is fixed (the Имоти tab and match rows). */
export function ScheduleViewingOnDeal({
  context,
  property,
}: {
  context: DealViewingContext;
  property: ScheduleViewingDialogProps["property"];
}) {
  return (
    <ScheduleViewingDialog
      property={property}
      deals={[context.deal]}
      brokers={context.brokers}
      defaultBrokerId={context.defaultBrokerId}
      clients={{ [context.deal.id]: context.clients }}
      owners={context.owners[property.id] ?? []}
      triggerVariant="ghost"
    />
  );
}

/** Schedules a viewing (spec: property-deals, FR-VIE-01; `dialog-schedule-viewing.png`). */
export function ScheduleViewingDialog(props: ScheduleViewingDialogProps) {
  const t = useTranslations("ScheduleViewing");
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        size="sm"
        variant={props.triggerVariant ?? "outline"}
        onClick={() => setOpen(true)}
        aria-label={t("scheduleFor", { code: props.property.code })}
      >
        <CalendarPlus className="mr-1 h-4 w-4" />
        {t("schedule")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("schedule")}</DialogTitle>
            <DialogDescription>{props.property.label}</DialogDescription>
          </DialogHeader>
          {open &&
            (props.deals.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noDeals")}</p>
            ) : (
              <ScheduleViewingForm {...props} onDone={() => setOpen(false)} />
            ))}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ScheduleViewingForm({
  property,
  deals,
  brokers,
  defaultBrokerId,
  clients,
  owners,
  onDone,
}: ScheduleViewingDialogProps & { onDone: () => void }) {
  const t = useTranslations("ScheduleViewing");
  const enums = useTranslations("Enums");
  const router = useRouter();
  const [dealId, setDealId] = useState(deals.length === 1 ? deals[0].id : "");
  const [duration, setDuration] = useState(String(VIEWING_DEFAULT_DURATION));
  // Unticked contacts; everything else offered as a client is attending.
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [ownersIn, setOwnersIn] = useState<Set<string>>(new Set());
  const [state, formAction, pending] = useActionState(scheduleViewingAction, initialState);

  const dealClients = useMemo(() => clients[dealId] ?? [], [clients, dealId]);
  const ownerOptions = ownerChoices(dealClients, owners);
  const attendees = chosenAttendees(dealClients, owners, skipped, ownersIn);

  useEffect(() => {
    if (!state.success) return;
    toast.success(t("scheduled"));
    onDone();
    router.refresh();
  }, [state, onDone, router, t]);

  useEffect(() => {
    if (!state.success && state.error && !state.fieldErrors) toast.error(state.error);
  }, [state]);

  const fieldErrors = !state.success ? state.fieldErrors : undefined;

  function toggle(set: Set<string>, id: string): Set<string> {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="opportunity_id" value={dealId} />
      <input type="hidden" name="property_id" value={property.id} />
      <input type="hidden" name="duration_minutes" value={duration} />
      <input type="hidden" name="attendees" value={JSON.stringify(attendees)} />

      <div className="space-y-1.5">
        <Label htmlFor="viewing-deal">
          {t("deal")} <span className="text-destructive">*</span>
        </Label>
        <Select
          value={dealId}
          onValueChange={(value) => {
            setDealId((value as string) ?? "");
            setSkipped(new Set());
          }}
          disabled={deals.length === 1}
          required
        >
          <SelectTrigger id="viewing-deal" className="w-full">
            <SelectValue>{(value: string) => deals.find((deal) => deal.id === value)?.title ?? t("dealPlaceholder")}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {deals.map((deal) => (
              <SelectItem key={deal.id} value={deal.id}>
                {deal.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="viewing-title">{t("titleLabel")}</Label>
        <Input id="viewing-title" name="title" required maxLength={300} defaultValue={t("defaultTitle", { code: property.code })} />
        {fieldErrors?.title && <p className="text-xs text-destructive">{fieldErrors.title[0]}</p>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="viewing-at">{t("scheduledAt")}</Label>
          <DateTimePicker id="viewing-at" name="scheduled_at" required aria-invalid={!!fieldErrors?.scheduled_at} />
          {fieldErrors?.scheduled_at && <p className="text-xs text-destructive">{fieldErrors.scheduled_at[0]}</p>}
        </div>
        <div className="space-y-1.5">
          <Label>{t("assignedTo")}</Label>
          <BrokerSelect
            name="assigned_to"
            brokers={brokers}
            defaultValue={defaultBrokerId ?? undefined}
            allowUnassigned={false}
            ariaLabel={t("assignedTo")}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="viewing-duration">{t("duration")}</Label>
        <Select value={duration} onValueChange={(value) => setDuration((value as string) ?? String(VIEWING_DEFAULT_DURATION))}>
          <SelectTrigger id="viewing-duration" className="w-full sm:w-40">
            <SelectValue>{(value: string) => t("minutes", { count: Number(value) })}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {DURATIONS.map((minutes) => (
              <SelectItem key={minutes} value={String(minutes)}>
                {t("minutes", { count: minutes })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {(dealClients.length > 0 || ownerOptions.length > 0) && (
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium">{t("attendees")}</legend>
          <div className="flex flex-wrap gap-2">
            {dealClients.map((c) => (
              <AttendeeChip
                key={`c-${c.contact_id}`}
                name={c.name}
                role={enums("viewingAttendeeRole.client")}
                active={!skipped.has(c.contact_id)}
                onClick={() => setSkipped((set) => toggle(set, c.contact_id))}
              />
            ))}
            {ownerOptions.map((o) => (
              <AttendeeChip
                key={`o-${o.contact_id}`}
                name={o.name}
                role={enums("viewingAttendeeRole.owner")}
                active={ownersIn.has(o.contact_id)}
                onClick={() => setOwnersIn((set) => toggle(set, o.contact_id))}
              />
            ))}
          </div>
        </fieldset>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={pending || !dealId}>
          <CalendarPlus className="mr-1 h-4 w-4" />
          {pending ? t("saving") : t("submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

function AttendeeChip({ name, role, active, onClick }: { name: string; role: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors",
        active ? "border-primary bg-primary/10 text-ink" : "border-border bg-surface text-muted-foreground hover:bg-muted",
      )}
    >
      <span className="font-medium">{name}</span>
      <span className="text-xs text-muted-foreground">{role}</span>
    </button>
  );
}
