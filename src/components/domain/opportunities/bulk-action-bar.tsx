"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { UserRound, X } from "lucide-react";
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
import { BrokerSelect } from "@/components/domain/members/broker-select";
import { bulkUpdateOpportunitiesAction } from "@/app/(dashboard)/opportunities/actions";
import type { ActiveBroker } from "@/domain/members/types";

type BulkAction = "owner";

/**
 * Bulk actions on the selected deals (spec data-history rules 15–17, FR-OPP-17): a bar that
 * shows with a selection, above the list on a wide screen and pinned to the bottom on a phone.
 * Each action asks for its value and confirms with the count; one save, then a toast with what
 * was updated and skipped, the selection cleared and the list reloaded.
 */
export function BulkActionBar({
  selectedIds,
  brokers,
  onClear,
}: {
  selectedIds: string[];
  /** Active members: the only owners a deal can get (rule 13). */
  brokers: ActiveBroker[];
  onClear: () => void;
}) {
  const t = useTranslations("OpportunitiesPage.bulk");
  const router = useRouter();
  const [action, setAction] = useState<BulkAction | null>(null);
  const [owner, setOwner] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = selectedIds.length;

  if (count === 0) return null;

  function open(next: BulkAction) {
    setError(null);
    setAction(next);
  }

  async function apply(change: Record<string, unknown>) {
    setPending(true);
    setError(null);
    try {
      const result = await bulkUpdateOpportunitiesAction({ ids: selectedIds, change });
      if (!result.success) {
        setError(result.error);
        return;
      }
      const { updated, skipped } = result.data;
      toast.success(skipped > 0 ? t("resultSkipped", { updated, skipped }) : t("result", { updated }));
      setAction(null);
      onClear();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div
        className="fixed inset-x-0 bottom-0 z-40 flex flex-wrap items-center gap-2 border-t border-border bg-card px-4 py-3 sm:static sm:z-auto sm:border-t-0 sm:border-b sm:bg-accent/40 sm:px-5"
        data-testid="bulk-action-bar"
      >
        <span className="text-body-strong text-ink tabular-nums" aria-live="polite">
          {t("selected", { count })}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          <X className="size-4" aria-hidden />
          {t("clear")}
        </Button>
        <div className="flex flex-1 flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => open("owner")}>
            <UserRound className="size-4" aria-hidden />
            {t("changeOwner")}
          </Button>
        </div>
      </div>

      <BulkDialog
        open={action === "owner"}
        onOpenChange={(next) => !pending && setAction(next ? "owner" : null)}
        title={t("changeOwner")}
        question={t("confirmOwner", { count })}
        error={error}
        pending={pending}
        canApply={owner !== ""}
        onApply={() => apply({ assigned_to: owner })}
      >
        <div className="space-y-2">
          <Label>{t("ownerLabel")}</Label>
          <BrokerSelect
            brokers={brokers}
            value={owner}
            onValueChange={setOwner}
            allowUnassigned={false}
            disabled={pending}
            ariaLabel={t("ownerLabel")}
            placeholder={t("ownerLabel")}
          />
        </div>
      </BulkDialog>
    </>
  );
}

/** One bulk action's dialog: its field, the count question, an error kept in the dialog. */
export function BulkDialog({
  open,
  onOpenChange,
  title,
  question,
  error,
  pending,
  canApply,
  onApply,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  question: string;
  error: string | null;
  pending: boolean;
  canApply: boolean;
  onApply: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("OpportunitiesPage.bulk");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="bulk-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{question}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          {children}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button type="button" onClick={onApply} disabled={pending || !canApply}>
            {pending ? t("saving") : t("apply")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
