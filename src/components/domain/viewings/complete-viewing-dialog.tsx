"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useNow, useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarPlus, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { completeViewingAction } from "@/app/(dashboard)/opportunities/[id]/viewings/actions";
import type { Task } from "@/domain/tasks/types";
import type { ViewingInterest } from "@/domain/viewings/types";
import { VIEWING_INTERESTS } from "@/domain/viewings/validation";
import { followUpDueDefault } from "@/domain/viewings/follow-up";
import { actionErrorMessage } from "@/lib/action-errors";
import { DEFAULT_AGENCY_TIMEZONE } from "@/lib/time/agency-day";
import { cn } from "@/lib/utils";
export { isViewingTask } from "./viewing-task";

type CompleteViewingDialogProps = {
  task: Task;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The agency's timezone: the follow-up is proposed for its next day at 10:00. */
  timeZone?: string;
};

/**
 * Completes a viewing (FR-VIE-02, FR-VIE-03): done with an interest and feedback, or a no-show,
 * and a prefilled follow-up the broker can untick or change.
 */
export function CompleteViewingDialog({ task, open, onOpenChange, timeZone = DEFAULT_AGENCY_TIMEZONE }: CompleteViewingDialogProps) {
  const t = useTranslations("CompleteViewing");
  const enums = useTranslations("Enums");
  const router = useRouter();
  const now = useNow();
  const [status, setStatus] = useState<"done" | "no_show">("done");
  const [interest, setInterest] = useState<ViewingInterest | null>(null);
  const [feedback, setFeedback] = useState("");
  const [withFollowUp, setWithFollowUp] = useState(true);
  const [followUpTitle, setFollowUpTitle] = useState(() => t("followUpTitle"));
  const [followUpDue, setFollowUpDue] = useState(() => followUpDueDefault(timeZone, now));
  const [error, setError] = useState("");
  const [interestError, setInterestError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setInterestError("");
    setSaving(true);
    const result = await completeViewingAction(task.id, {
      status,
      interest: status === "done" ? interest : null,
      feedback,
      follow_up: withFollowUp && followUpTitle.trim() && followUpDue ? { title: followUpTitle.trim(), due_at: followUpDue } : null,
    });
    setSaving(false);

    if (!result.success) {
      if (result.fieldErrors?.interest) setInterestError(result.fieldErrors.interest[0]);
      else setError(actionErrorMessage(result));
      router.refresh();
      return;
    }
    if (result.data.followUpFailed) toast.warning(t("followUpFailed"));
    else toast.success(t("completed"));
    onOpenChange(false);
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{task.title}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">{t("result")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(["done", "no_show"] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  variant={status === value ? "default" : "outline"}
                  aria-pressed={status === value}
                  className="h-11 sm:h-9"
                  onClick={() => setStatus(value)}
                >
                  {value === "done" ? t("done") : t("noShow")}
                </Button>
              ))}
            </div>
          </fieldset>

          {status === "done" && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">
                {t("interest")} <span className="text-destructive">*</span>
              </legend>
              <div className="flex flex-wrap gap-2" aria-describedby={interestError ? "viewing-interest-error" : undefined}>
                {VIEWING_INTERESTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={interest === value}
                    onClick={() => {
                      setInterest(value);
                      setInterestError("");
                    }}
                    className={cn(
                      "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm transition-colors",
                      interest === value ? "border-primary bg-primary/10 font-medium text-ink" : "border-border bg-surface text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {interest === value && <Check className="h-3.5 w-3.5" />}
                    {enums(`viewingInterest.${value}`)}
                  </button>
                ))}
              </div>
              {interestError && (
                <p id="viewing-interest-error" className="text-xs text-destructive">
                  {interestError}
                </p>
              )}
            </fieldset>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="viewing-feedback">{t("feedback")}</Label>
            <Textarea
              id="viewing-feedback"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder={t("feedbackPlaceholder")}
              rows={3}
              maxLength={2000}
              className="resize-none"
            />
          </div>

          <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="viewing-follow-up" className="flex items-center gap-2 font-medium">
                <CalendarPlus className="h-4 w-4 text-primary" />
                {t("followUp")}
              </Label>
              <Switch id="viewing-follow-up" aria-label={t("followUp")} checked={withFollowUp} onCheckedChange={setWithFollowUp} />
            </div>
            {withFollowUp && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="viewing-follow-up-title" className="text-xs">
                    {t("followUpTitleLabel")}
                  </Label>
                  <Input id="viewing-follow-up-title" value={followUpTitle} onChange={(e) => setFollowUpTitle(e.target.value)} maxLength={300} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="viewing-follow-up-due" className="text-xs">
                    {t("followUpDue")}
                  </Label>
                  <DateTimePicker id="viewing-follow-up-due" value={followUpDue} onChange={setFollowUpDue} />
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t("saving") : t("submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
