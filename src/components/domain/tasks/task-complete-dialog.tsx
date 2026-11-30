"use client";
import { useTranslations } from "next-intl";


import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { TASK_TYPE_CONFIG } from "./task-card";
import type { Task, TaskType } from "@/domain/tasks/types";
import type { Stage } from "@/domain/stages/types";
import type { ActionResult } from "@/lib/actions";
import { actionErrorMessage } from "@/lib/action-errors";
import type { CompleteTaskWithNextInput } from "@/domain/tasks/types";
import { TASK_TYPES } from "@/domain/tasks/validation";
import type { ActiveBroker } from "@/domain/members/types";
import { BrokerSelect } from "@/components/domain/members/broker-select";
import { useStageTranslation } from "@/lib/i18n/use-stage-translation";
import { ChevronDown, ChevronUp, CalendarPlus, ArrowRightCircle } from "lucide-react";
import { PropertyPicker } from "@/components/domain/properties/property-picker";
import type { PropertyOption } from "@/domain/properties/types";
import { CompleteViewingDialog, isViewingTask } from "@/components/domain/viewings/complete-viewing-dialog";

interface TaskCompleteDialogProps {
  task: Task | null;
  stages?: Stage[];
  brokers?: ActiveBroker[];
  /** The deal's linked properties, offered first when the next task is a viewing. */
  linkedProperties?: PropertyOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  completeAction: (taskId: string, input: CompleteTaskWithNextInput) => Promise<ActionResult<any>>;
  /** The agency's timezone, for the viewing follow-up's default time. */
  timeZone?: string;
}

/**
 * Completes a task. A viewing task with a deal and a property is a viewing (AD-073): it opens the
 * viewing's own dialog, so no entry (Today, the deal's tasks) can complete it plainly.
 */
export function TaskCompleteDialog(props: TaskCompleteDialogProps) {
  if (props.task && isViewingTask(props.task)) {
    return <CompleteViewingDialog task={props.task} open={props.open} onOpenChange={props.onOpenChange} timeZone={props.timeZone} />;
  }
  return <PlainTaskCompleteDialog {...props} />;
}

function PlainTaskCompleteDialog({
  task,
  stages = [],
  brokers = [],
  linkedProperties = [],
  open,
  onOpenChange,
  completeAction,
}: TaskCompleteDialogProps) {
  const t = useTranslations('TaskCompleteDialog');
  const getStageName = useStageTranslation();
  const router = useRouter();
  const [outcome, setOutcome] = useState("");
  const [showNextTask, setShowNextTask] = useState(false);
  const [showStageChange, setShowStageChange] = useState(false);
  const [nextTitle, setNextTitle] = useState("");
  const [nextType, setNextType] = useState<TaskType | "">("");
  const [nextDueAt, setNextDueAt] = useState("");
  const [nextProperty, setNextProperty] = useState<PropertyOption | null>(null);
  const [nextAssignedTo, setNextAssignedTo] = useState(task?.assigned_to ?? "none");
  const [newStageId, setNewStageId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Non-terminal stages only for stage change
  const activeStages = stages.filter((s) => !s.is_terminal);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!outcome.trim()) {
      setError(t("error.missingOutcome"));
      return;
    }

    setLoading(true);
    setError("");

    const input: CompleteTaskWithNextInput = {
      outcome: outcome.trim(),
    };

    if (!task) return;

    if (showNextTask && nextTitle.trim()) {
      input.next_task = {
        title: nextTitle.trim(),
        task_type: (nextType as TaskType) || null,
        due_at: nextDueAt || null,
        opportunity_id: task.opportunity_id,
        assigned_to: nextAssignedTo === "none" ? null : nextAssignedTo,
        property_id: nextType === "viewing" ? (nextProperty?.id ?? null) : null,
      };
    }

    if (showStageChange && newStageId) {
      input.new_stage_id = newStageId;
    }

    const result = await completeAction(task.id, input);

    if (result.success) {
      // Reset form
      setOutcome("");
      setNextTitle("");
      setNextType("");
      setNextDueAt("");
      setNextProperty(null);
      setNewStageId("");
      setShowNextTask(false);
      setShowStageChange(false);
      onOpenChange(false);
      router.refresh();
    } else {
      setError(actionErrorMessage(result));
      // The task may have been completed or cancelled elsewhere: show its current state.
      router.refresh();
    }

    setLoading(false);
  }

  function handleClose() {
    setError("");
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription className="text-sm">
            {t("description", { title: task?.title ?? "" })}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Required: Outcome */}
          <div className="space-y-2">
            <Label htmlFor="outcome" className="text-sm font-medium">
              {t("fields.outcome.label")} <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="outcome"
              placeholder={t("fields.outcome.placeholder")}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              rows={3}
              className="resize-none"
              autoFocus
            />
          </div>

          {/* Optional: Schedule Next Action */}
          <div className="rounded-lg border bg-muted/30 p-3">
            <button
              type="button"
              className="flex w-full items-center justify-between text-sm font-medium"
              onClick={() => setShowNextTask(!showNextTask)}
            >
              <span className="flex items-center gap-2">
                <CalendarPlus className="h-4 w-4 text-primary" />
                {t("fields.nextTask.schedule")}
              </span>
              {showNextTask ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </button>

            {showNextTask && (
              <div className="mt-3 space-y-3 border-t pt-3">
                <div className="space-y-1.5">
                  <Label htmlFor="next-title" className="text-xs">{t("fields.nextTask.title")}</Label>
                  <Input
                    id="next-title"
                    placeholder={t("fields.nextTask.placeholder")}
                    value={nextTitle}
                    onChange={(e) => setNextTitle(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="next-type" className="text-xs">{t("fields.nextTask.type")}</Label>
                    <Select value={nextType} onValueChange={(v) => setNextType(v as TaskType)}>
                      <SelectTrigger id="next-type">
                        <SelectValue placeholder={t("fields.nextTask.typePlaceholder")}>
                          {(value) => (value ? t(`types.${value}` as never) : t("fields.nextTask.typePlaceholder"))}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {TASK_TYPES.map((taskType) => {
                          const config = TASK_TYPE_CONFIG[taskType];
                          const Icon = config.icon;
                          return (
                            <SelectItem key={taskType} value={taskType}>
                              <span className="flex items-center gap-2">
                                <Icon className="h-3.5 w-3.5" />
                                {t(`types.${taskType}` as any)}
                              </span>
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="next-due" className="text-xs">{t("fields.nextTask.dueDate")}</Label>
                    <DateTimePicker id="next-due" value={nextDueAt} onChange={setNextDueAt} />
                  </div>
                </div>

                {nextType === "viewing" && task?.opportunity_id && (
                  <div className="space-y-1.5">
                    <Label htmlFor="next-property" className="text-xs">{t("fields.nextTask.property")}</Label>
                    <PropertyPicker
                      id="next-property"
                      name="next_property_id"
                      defaultValue={nextProperty}
                      suggestions={linkedProperties}
                      onChange={setNextProperty}
                    />
                  </div>
                )}

                {brokers.length > 0 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="next-assigned-to" className="text-xs">{t("fields.nextTask.assignTo")}</Label>
                    <BrokerSelect
                      name="next_assigned_to"
                      brokers={brokers}
                      value={nextAssignedTo}
                      onValueChange={setNextAssignedTo}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Optional: Change Stage */}
          {activeStages.length > 0 && (
            <div className="rounded-lg border bg-muted/30 p-3">
              <button
                type="button"
                className="flex w-full items-center justify-between text-sm font-medium"
                onClick={() => setShowStageChange(!showStageChange)}
              >
                <span className="flex items-center gap-2">
                  <ArrowRightCircle className="h-4 w-4 text-primary" />
                  {t("fields.stage.advance")}
                </span>
                {showStageChange ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </button>

              {showStageChange && (
                <div className="mt-3 border-t pt-3">
                  <Select value={newStageId} onValueChange={(val) => setNewStageId(val as string ?? "")}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("fields.stage.placeholder")}>
                      {(val) => getStageName(activeStages.find((s) => s.id === val)?.name ?? "") || t("fields.stage.placeholder")}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {activeStages.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {getStageName(s.name)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="text-sm text-destructive">{error}</p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose} disabled={loading}>{t("actions.cancel")}</Button>
            <Button type="submit" disabled={loading}>
              {loading ? t("actions.saving") : t("actions.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
