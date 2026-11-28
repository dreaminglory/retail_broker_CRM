"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { BrokerSelect } from "@/components/domain/members/broker-select";
import { deactivateMember } from "@/app/(dashboard)/settings/team/actions";
import { hasOpenWork, openWorkParts } from "@/domain/members/open-work";
import type { ActiveBroker, OpenWork } from "@/domain/members/types";

type Choice = "give" | "keep";

/**
 * Deactivating a member (spec data-history rules 9–10): shows their open work and asks who gets
 * it, or keeps it with them; one save does both (AD-068). With no open work it is a plain
 * confirmation. Errors stay in the dialog. `work` is null while the counts load.
 */
export function DeactivateMemberDialog({
  open,
  onOpenChange,
  membershipId,
  memberName,
  work,
  loadError,
  members,
  defaultHandTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  membershipId: string;
  memberName: string;
  work: OpenWork | null;
  loadError: string | null;
  /** Active members who can take the work over (the leaver left out). */
  members: ActiveBroker[];
  /** The person deactivating, when they are in `members`. */
  defaultHandTo: string | null;
}) {
  const t = useTranslations("SettingsTeam.deactivate");
  const [choice, setChoice] = useState<Choice>("give");
  const [handTo, setHandTo] = useState<string>(defaultHandTo ?? members[0]?.id ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = (counts: OpenWork) =>
    openWorkParts(counts).map(({ kind, count }) => t(kind, { count })).join(" · ");
  const withWork = work !== null && hasOpenWork(work);
  const giving = withWork && choice === "give";

  async function submit() {
    setPending(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.set("membershipId", membershipId);
      formData.set("handToUserId", giving ? handTo : "");
      const result = await deactivateMember(formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      toast.success(
        hasOpenWork(result.data) ? t("doneMoved", { name: memberName, list: list(result.data) }) : t("done", { name: memberName }),
      );
      onOpenChange(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" data-testid="deactivate-member-dialog">
        <DialogHeader>
          <DialogTitle>{t("title", { name: memberName })}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {loadError ? (
            <p className="text-sm text-destructive">{loadError}</p>
          ) : work === null ? (
            <p className="text-sm text-muted-foreground" aria-live="polite">{t("loading")}</p>
          ) : !withWork ? (
            <p className="text-sm text-muted-foreground">{t("noWork")}</p>
          ) : (
            <>
              <p className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-ink" data-testid="open-work">
                {t("stillOwns", { list: list(work) })}
              </p>
              <RadioGroup value={choice} onValueChange={(value: Choice) => setChoice(value)} className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="give" id="deactivate-give" />
                    <Label htmlFor="deactivate-give">{t("giveTo")}</Label>
                  </div>
                  <div className="pl-6">
                    <BrokerSelect
                      brokers={members}
                      value={handTo}
                      onValueChange={setHandTo}
                      allowUnassigned={false}
                      disabled={choice !== "give" || pending}
                      ariaLabel={t("giveToLabel")}
                      placeholder={t("giveToLabel")}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="keep" id="deactivate-keep" />
                    <Label htmlFor="deactivate-keep">{t("keep")}</Label>
                  </div>
                  <p className="pl-6 text-xs text-muted-foreground">{t("keepHint")}</p>
                </div>
              </RadioGroup>
            </>
          )}

          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={submit}
            disabled={pending || work === null || loadError !== null || (giving && !handTo)}
          >
            {pending ? t("saving") : t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
