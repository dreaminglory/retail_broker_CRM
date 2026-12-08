"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { TaskCompleteDialog } from "../tasks/task-complete-dialog";
import { TaskActionsMenu } from "../tasks/task-actions-menu";
import { TaskCreateForm } from "../tasks/task-create-form";
import type { Task, CompleteTaskWithNextInput } from "@/domain/tasks/types";
import type { ActiveBroker } from "@/domain/members/types";
import type { Stage } from "@/domain/stages/types";
import type { ActionResult } from "@/lib/actions";
import { Plus, Calendar, Check, CheckCircle2, Circle } from "lucide-react";
import { TaskPropertyLine } from "../tasks/task-property-line";
import { useTaskOutcome } from "../tasks/task-outcome";
import type { PropertyOption } from "@/domain/properties/types";
import { isPast } from "date-fns";
import { useTranslations, useFormatter } from "next-intl";

interface TaskListProps {
  opportunityId: string;
  tasks: Task[];
  brokers: ActiveBroker[];
  stages: Stage[];
  /** The agency's timezone: due times are shown in agency time. */
  timeZone: string;
  /** The deal's active linked properties, offered first for a viewing. */
  linkedProperties?: PropertyOption[];
  createAction: (
    opportunityId: string,
    prevState: ActionResult,
    formData: FormData
  ) => Promise<ActionResult<{ id: string }>>;
  /** Completes with the outcome, an optional next task and stage (AD-014, FR-TSK-04). */
  completeAction: (id: string, input: CompleteTaskWithNextInput) => Promise<ActionResult<unknown>>;
}

export function TaskList({
  opportunityId,
  tasks,
  brokers,
  stages,
  timeZone,
  linkedProperties = [],
  createAction,
  completeAction,
}: TaskListProps) {
  const t = useTranslations("OpportunityTaskList");
  const outcomeText = useTaskOutcome();
  const format = useFormatter();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [completeTarget, setCompleteTarget] = useState<Task | null>(null);

  // The next step first (deal.png): the earliest due, undated last.
  const pendingTasks = tasks
    .filter((t) => t.status === "pending")
    .sort((a, b) => (a.due_at ?? "\uffff").localeCompare(b.due_at ?? "\uffff"));
  const tCard = useTranslations("TaskCard");
  const completedTasks = tasks.filter((t) => t.status === "completed");

  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-section text-ink">
          <CheckCircle2 className="size-4 text-muted-foreground" />
          {t("title")} ({pendingTasks.length} {t("pending")})
        </h3>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger
            render={
              <Button variant="outline" size="sm" className="h-8">
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {t("addBtn")}
              </Button>
            }
          />
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("addTitle")}</DialogTitle>
            </DialogHeader>
            <TaskCreateForm
              opportunityId={opportunityId}
              brokers={brokers}
              linkedProperties={linkedProperties}
              createAction={createAction}
              onCreated={() => {
                setOpen(false);
                router.refresh();
              }}
            />
          </DialogContent>
        </Dialog>
      </div>

      <div className="space-y-3">
        {pendingTasks.length === 0 ? (
          <div className="rounded-md border border-dashed border-border-strong py-6 text-center text-body text-muted-foreground">
            {t("noPendingTasks")}
          </div>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-md border border-border">
            {pendingTasks.map((task, index) => {
              const overdue = task.due_at && isPast(new Date(task.due_at));
              const next = index === 0;
              return (
                <div
                  key={task.id}
                  className={next ? "flex flex-wrap items-start gap-3 border-l-2 border-l-primary bg-info-soft p-4" : "flex items-start gap-3 p-3"}
                >
                  {!next && (
                    <button
                      onClick={() => setCompleteTarget(task)}
                      aria-label={t("completeTask", { title: task.title })}
                      className="mt-0.5 rounded-full text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      <Circle className="size-4" />
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className={next ? "text-body-strong text-ink" : "text-body font-medium text-ink"}>{task.title}</p>
                    {task.property && <TaskPropertyLine property={task.property} />}
                    {task.description && (
                      <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                        {task.description}
                      </p>
                    )}
                    {task.due_at && (
                      <div className={`mt-1.5 flex items-center gap-1.5 text-xs ${overdue ? "font-semibold text-overdue" : "text-muted-foreground"}`}>
                        <Calendar className="h-3.5 w-3.5" />
                        {format.dateTime(new Date(task.due_at), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone })}
                        {overdue && <Badge variant="overdue" className="ml-1">{t("overdue")}</Badge>}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {next && (
                      <Button
                        emphasis="action"
                        size="sm"
                        onClick={() => setCompleteTarget(task)}
                        aria-label={t("completeTask", { title: task.title })}
                      >
                        <Check className="size-4" aria-hidden />
                        {tCard("complete")}
                      </Button>
                    )}
                    <TaskActionsMenu task={task} timeZone={timeZone} brokers={brokers} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {completedTasks.length > 0 && (
          <div className="mt-6">
            <h4 className="mb-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {t("completedSection")}
            </h4>
            <div className="space-y-2 opacity-70">
              {completedTasks.map((task) => (
                <div key={task.id} className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-done shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm line-through">{task.title}</p>
                    {task.outcome && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {t("outcomeLabel")}: {outcomeText(task.outcome)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>


      {/* Complete Task Dialog: outcome, next task and stage in one step */}
      <TaskCompleteDialog
        open={!!completeTarget}
        onOpenChange={(o: boolean) => {
          if (!o) setCompleteTarget(null);
        }}
        task={completeTarget}
        stages={stages}
        brokers={brokers}
        linkedProperties={linkedProperties}
        completeAction={completeAction}
        timeZone={timeZone}
      />
    </section>
  );
}
