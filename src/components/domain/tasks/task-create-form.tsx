"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BrokerSelect } from "@/components/domain/members/broker-select";
import { PropertyPicker } from "@/components/domain/properties/property-picker";
import { TASK_TYPES } from "@/domain/tasks/validation";
import type { TaskType } from "@/domain/tasks/types";
import type { ActiveBroker } from "@/domain/members/types";
import type { PropertyOption } from "@/domain/properties/types";
import type { ActionResult } from "@/lib/actions";
import { TASK_TYPE_CONFIG } from "./task-card";

export type CreateTaskAction = (
  opportunityId: string,
  prevState: ActionResult,
  formData: FormData,
) => Promise<ActionResult<{ id: string }>>;

type TaskCreateFormProps = {
  opportunityId: string;
  brokers: ActiveBroker[];
  /** The deal's active linked properties, offered first for a viewing. */
  linkedProperties?: readonly PropertyOption[];
  createAction: CreateTaskAction;
  /** After a save; the caller closes its dialog and refreshes. */
  onCreated: () => void;
};

const initialState: ActionResult<{ id: string }> = { success: false, error: "" };

/**
 * The task fields of a deal: on the deal page's Задачи and behind + Ново → Задача once a deal is
 * picked (FR-SHL-01). One form, so both save the same way.
 */
export function TaskCreateForm({ opportunityId, brokers, linkedProperties = [], createAction, onCreated }: TaskCreateFormProps) {
  const t = useTranslations("OpportunityTaskList");
  const tTypes = useTranslations("TaskCompleteDialog");
  const [taskType, setTaskType] = useState<TaskType | "">("");
  // Remounts the property picker so a saved form starts empty.
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState(
    createAction.bind(null, opportunityId) as (
      prevState: ActionResult<{ id: string }>,
      formData: FormData,
    ) => Promise<ActionResult<{ id: string }>>,
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state.success) return;
    const timer = setTimeout(() => {
      formRef.current?.reset();
      setTaskType("");
      setFormKey((key) => key + 1);
      onCreated();
    }, 0);
    return () => clearTimeout(timer);
    // onCreated is a fresh closure each render; run once per saved state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const fieldErrors = !state.success ? state.fieldErrors : undefined;

  return (
    <form ref={formRef} action={formAction} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="title">
          {t("taskTitleLabel")} <span className="text-destructive">*</span>
        </Label>
        <Input
          id="title"
          name="title"
          maxLength={150}
          placeholder={t("taskTitlePlaceholder")}
          required
          aria-invalid={!!fieldErrors?.title}
        />
        {fieldErrors?.title && <p className="text-xs text-destructive">{fieldErrors.title[0]}</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="task_type">{t("typeLabel")}</Label>
        <input type="hidden" name="task_type" value={taskType} />
        <Select value={taskType} onValueChange={(value) => setTaskType((value as TaskType) ?? "")}>
          <SelectTrigger id="task_type" className="w-full">
            <SelectValue>{(value: string) => (value ? tTypes(`types.${value}` as never) : t("typePlaceholder"))}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TASK_TYPES.map((type) => {
              const Icon = TASK_TYPE_CONFIG[type].icon;
              return (
                <SelectItem key={type} value={type}>
                  <span className="flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5" />
                    {tTypes(`types.${type}` as never)}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </div>

      {taskType === "viewing" && (
        <div className="space-y-1.5">
          <Label htmlFor="property_id">{t("propertyLabel")}</Label>
          <PropertyPicker
            key={formKey}
            id="property_id"
            name="property_id"
            suggestions={linkedProperties}
            invalid={!!fieldErrors?.property_id}
          />
          {fieldErrors?.property_id && <p className="text-xs text-destructive">{fieldErrors.property_id[0]}</p>}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="due_at">{t("dueAtLabel")}</Label>
        <DateTimePicker id="due_at" name="due_at" aria-invalid={!!fieldErrors?.due_at} />
        {fieldErrors?.due_at && <p className="text-xs text-destructive">{fieldErrors.due_at[0]}</p>}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">{t("descriptionLabel")}</Label>
        <Textarea id="description" name="description" maxLength={1000} rows={3} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="assigned_to">{t("assignedToLabel")}</Label>
        <BrokerSelect name="assigned_to" brokers={brokers} ariaLabel={t("assignedToLabel")} />
        {fieldErrors?.assigned_to && <p className="text-xs text-destructive">{fieldErrors.assigned_to[0]}</p>}
      </div>

      {!state.success && state.error && !state.fieldErrors && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}

      <Button type="submit" disabled={pending} className="w-full">
        {pending ? t("addingBtn") : t("submitAdd")}
      </Button>
    </form>
  );
}
