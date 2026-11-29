"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CalendarPlus, Columns3, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BrokerSelect } from "@/components/domain/members/broker-select";
import { bulkUpdateOpportunitiesAction } from "@/app/(dashboard)/opportunities/actions";
import type { ActiveBroker } from "@/domain/members/types";
import type { BulkUpdateResult } from "@/domain/opportunities/validation";
import type { Stage } from "@/domain/stages/types";
import { TASK_TYPES } from "@/domain/tasks/validation";
import { useStageTranslation } from "@/lib/i18n/use-stage-translation";

type BulkAction = "owner" | "stage" | "task";

const ACTION_BUTTON = "h-auto min-h-8 flex-col gap-1 whitespace-normal py-1.5 text-center leading-tight sm:flex-row sm:whitespace-nowrap";

/**
 * Bulk actions on the selected deals (spec data-history rules 15–17, FR-OPP-17): a bar that
 * shows with a selection, above the list on a wide screen and pinned to the bottom on a phone.
 * Each action asks for its value and confirms with the count; one save, then a toast with what
 * was updated and skipped, the selection cleared and the list reloaded.
 */
export function BulkActionBar({
  selectedIds,
  brokers,
  stages,
  onClear,
}: {
  selectedIds: string[];
  /** Active members: the only owners a deal can get (rule 13). */
  brokers: ActiveBroker[];
  /**
   * The agency's open stages: closing stays the close dialog's job, and the RPC refuses a
   * terminal stage (errors.bulk.stage_terminal, rule 18).
   */
  stages: Stage[];
  onClear: () => void;
}) {
  const t = useTranslations("OpportunitiesPage.bulk");
  const tTypes = useTranslations("TaskCompleteDialog");
  const tErrors = useTranslations("errors");
  const getStageName = useStageTranslation();
  const router = useRouter();
  const [action, setAction] = useState<BulkAction | null>(null);
  const [owner, setOwner] = useState("");
  const [stageId, setStageId] = useState("");
  const [title, setTitle] = useState("");
  const [taskType, setTaskType] = useState("");
  // A `datetime-local` value: the server reads it in agency time (agency-day.ts).
  const [dueAt, setDueAt] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = selectedIds.length;

  if (count === 0) return null;

  /** "2 deals updated, 1 already like that, 1 closed deal skipped": only the parts that apply. */
  function resultMessage({ updated, unchanged, skipped }: BulkUpdateResult): string {
    const parts = [t("result", { updated })];
    if (unchanged > 0) parts.push(t("unchangedPart", { unchanged }));
    if (skipped > 0) parts.push(t("skippedPart", { skipped }));
    return parts.join(", ");
  }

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
      toast.success(resultMessage(result.data));
      setAction(null);
      setOwner("");
      setStageId("");
      setTitle("");
      setTaskType("");
      setDueAt("");
      onClear();
      router.refresh();
    } catch {
      // The action never throws; this is the call itself failing (network, server down).
      toast.error(tErrors("unexpected"));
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
        {/* A phone gets three equal buttons under the count; a wide screen one row on the right. */}
        <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-1 sm:justify-end">
          <Button type="button" variant="outline" size="sm" className={ACTION_BUTTON} onClick={() => open("owner")}>
            <UserRound className="size-4" aria-hidden />
            {t("changeOwner")}
          </Button>
          <Button type="button" variant="outline" size="sm" className={ACTION_BUTTON} onClick={() => open("stage")}>
            <Columns3 className="size-4" aria-hidden />
            {t("moveStage")}
          </Button>
          <Button type="button" variant="outline" size="sm" className={ACTION_BUTTON} onClick={() => open("task")}>
            <CalendarPlus className="size-4" aria-hidden />
            {t("addTask")}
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

      <BulkDialog
        open={action === "stage"}
        onOpenChange={(next) => !pending && setAction(next ? "stage" : null)}
        title={t("moveStage")}
        question={t("confirmStage", { count })}
        error={error}
        pending={pending}
        canApply={stageId !== ""}
        onApply={() => apply({ stage_id: stageId })}
      >
        <div className="space-y-2">
          <Label>{t("stageLabel")}</Label>
          <Select value={stageId} onValueChange={(v) => setStageId((v as string) ?? "")} disabled={pending}>
            <SelectTrigger className="w-full" aria-label={t("stageLabel")}>
              <SelectValue placeholder={t("stageLabel")}>
                {(val: string) => (val ? getStageName(stages.find((s) => s.id === val)?.name) : t("stageLabel"))}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {stages.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {getStageName(s.name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{t("stageHint")}</p>
        </div>
      </BulkDialog>

      <BulkDialog
        open={action === "task"}
        onOpenChange={(next) => !pending && setAction(next ? "task" : null)}
        title={t("addTask")}
        question={t("confirmTask", { count })}
        error={error}
        pending={pending}
        canApply={title.trim() !== "" && taskType !== "" && dueAt !== ""}
        onApply={() => apply({ task: { title, task_type: taskType, due_at: dueAt } })}
      >
        <div className="space-y-2">
          <Label htmlFor="bulk-task-title">{t("taskTitle")}</Label>
          <Input
            id="bulk-task-title"
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
            disabled={pending}
          />
        </div>
        <div className="space-y-2">
          <Label>{t("taskType")}</Label>
          <Select value={taskType} onValueChange={(v) => setTaskType((v as string) ?? "")} disabled={pending}>
            <SelectTrigger className="w-full" aria-label={t("taskType")}>
              <SelectValue placeholder={t("taskType")}>
                {(val: string) => (val ? tTypes(`types.${val}` as never) : t("taskType"))}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {TASK_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {tTypes(`types.${type}` as never)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="bulk-task-due">{t("taskDue")}</Label>
          <Input
            id="bulk-task-due"
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            disabled={pending}
          />
          <p className="text-xs text-muted-foreground">{t("taskHint")}</p>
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
