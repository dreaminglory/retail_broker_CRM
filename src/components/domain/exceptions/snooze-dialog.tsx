"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlarmClock } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { endSnoozeAction, snoozeExceptionAction } from "@/app/(dashboard)/exceptions/actions";
import { snoozePresets, type SnoozableRule } from "@/domain/exceptions/validation";
import type { SnoozedItem } from "@/domain/exceptions/view";

type Choice = "tomorrow" | "inThreeDays" | "nextMonday" | "pick";
const CHOICES: Choice[] = ["tomorrow", "inThreeDays", "nextMonday", "pick"];

/** A date key shown as a day: noon UTC is the same date in any European agency timezone. */
const dayOf = (key: string) => new Date(`${key}T12:00:00Z`);

type SnoozeTarget = {
  opportunityId: string;
  ruleKey: SnoozableRule;
  /** The deal's title, named in the dialog. */
  title: string;
  /** The agency's today (`YYYY-MM-DD`), from the server. */
  today: string;
};

/** "Отложи до" (spec rule 17): a preset or a date up to 31 days ahead, and an optional reason. */
export function SnoozeForm({ opportunityId, ruleKey, title, today, onDone }: SnoozeTarget & { onDone: () => void }) {
  const t = useTranslations("ExceptionsPage.snooze");
  const format = useFormatter();
  const presets = snoozePresets(today);
  const [choice, setChoice] = useState<Choice>("tomorrow");
  const [picked, setPicked] = useState(presets.tomorrow);
  const [reason, setReason] = useState("");
  const [saving, startSaving] = useTransition();
  const groupId = useId();
  const dateId = useId();
  const reasonId = useId();

  const date = choice === "pick" ? picked : presets[choice];
  const short = (key: string) => format.dateTime(dayOf(key), { weekday: "short", day: "numeric", month: "short" });

  function save() {
    startSaving(async () => {
      const result = await snoozeExceptionAction({ opportunityId, ruleKey, date, reason });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(t("saved", { date: short(date) }));
      onDone();
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("title")}</DialogTitle>
        <DialogDescription className="[overflow-wrap:anywhere]">{t("description", { title })}</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <p id={groupId} className="text-sm font-medium">{t("when")}</p>
          <div role="radiogroup" aria-labelledby={groupId} className="flex flex-wrap gap-2">
            {CHOICES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={choice === option}
                onClick={() => setChoice(option)}
                className={cn(
                  "min-h-11 max-w-full rounded-full border px-3 text-left text-sm transition-colors sm:min-h-8",
                  choice === option ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted",
                )}
              >
                {t(`presets.${option}`)}
                {option !== "pick" && <span className="ml-1 opacity-80">· {short(presets[option])}</span>}
              </button>
            ))}
          </div>
        </div>

        {choice === "pick" && (
          <div className="space-y-1.5">
            <Label htmlFor={dateId}>{t("date")}</Label>
            <Input
              id={dateId}
              type="date"
              min={presets.min}
              max={presets.max}
              value={picked}
              onChange={(event) => setPicked(event.target.value)}
              className="h-11 sm:h-9"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor={reasonId}>{t("reason")}</Label>
          <Textarea
            id={reasonId}
            maxLength={200}
            rows={2}
            value={reason}
            placeholder={t("reasonPlaceholder")}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" className="h-11 sm:h-9" onClick={onDone}>
          {t("cancel")}
        </Button>
        <Button type="button" className="h-11 sm:h-9" disabled={saving || !date} onClick={save}>
          {t("save")}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The clock button on a deal row; hidden by the caller on critical cards (AD-071). */
export function SnoozeButton(target: SnoozeTarget) {
  const t = useTranslations("ExceptionsPage.snooze");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon-sm"
        aria-label={`${t("button")}: ${target.title}`}
        title={t("button")}
        className="shrink-0"
        onClick={() => setOpen(true)}
      >
        <AlarmClock aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {/* Mounted only while open: the form starts fresh each time. */}
          {open && <SnoozeForm {...target} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function RestoreButton({ id }: { id: string }) {
  const t = useTranslations("ExceptionsPage.snooze");
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-11 shrink-0 sm:h-8"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await endSnoozeAction(id);
          if (result.success) toast.success(t("restored"));
          else toast.error(result.error);
        })
      }
    >
      {t("restore")}
    </Button>
  );
}

/** "Отложени (N)" at the foot of a deal section (spec rule 17): collapsed, one row per snooze. */
export function SnoozedList({ items }: { items: SnoozedItem[] }) {
  const t = useTranslations("ExceptionsPage.snooze");
  const format = useFormatter();
  if (items.length === 0) return null;
  return (
    <details className="group mt-4 rounded-md border border-border bg-muted/40" data-testid="snoozed-list">
      <summary className="cursor-pointer select-none px-3 py-2 text-small font-medium text-muted-foreground">
        {t("list", { count: items.length })}
      </summary>
      <ul className="divide-y divide-border border-t border-border">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-body">
            <div className="min-w-0">
              <Link href={`/opportunities/${item.opportunityId}`} className="font-medium text-ink hover:underline [overflow-wrap:anywhere]">
                {item.title}
              </Link>
              <p className="text-xs text-muted-foreground">
                {t("by", {
                  name: item.snoozedByName,
                  date: format.dateTime(new Date(item.snoozedUntil), { weekday: "short", day: "numeric", month: "short" }),
                })}
              </p>
              {item.reason && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.reason}</p>}
            </div>
            <RestoreButton id={item.id} />
          </li>
        ))}
      </ul>
    </details>
  );
}
