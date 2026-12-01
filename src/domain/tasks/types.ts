/**
 * Task domain types.
 * AD-005: Minimal task entity in Sprint 1.
 * Sprint 2: Enhanced with task types, mandatory outcomes, and
 * the "complete → schedule next" workflow (AD-014).
 */

import type { ReschedulePreset } from './reschedule';
import type { TaskCallPhone } from './call-phone';

export type TaskStatus = 'pending' | 'completed' | 'cancelled';

/** AD-013: Task type categorization for UI display and filtering. */
export type TaskType = 'call' | 'follow_up' | 'viewing' | 'meeting' | 'email' | 'other';

/** AD-065: phone, Viber and WhatsApp on a `call` task, email on an `email` task. */
export type TaskChannel = 'phone' | 'viber' | 'whatsapp' | 'email';

export interface Task {
  id: string;
  agency_id: string;

  /** FK → opportunities. Null for standalone tasks (rare in Sprint 1). */
  opportunity_id: string | null;

  /** FK → contacts. Optional context. */
  contact_id: string | null;

  title: string;
  description: string | null;

  /** AD-013: Categorizes the task for display and filtering. */
  task_type: TaskType | null;

  /** When the task is due. */
  due_at: string | null;

  status: TaskStatus;

  /**
   * Notes recorded when completing the task.
   * Required in Sprint 2 completion workflows (AD-014).
   */
  outcome: string | null;

  completed_at: string | null;

  /** FK → auth.users. Task owner (broker). */
  assigned_to: string | null;

  /** FK → properties. The property of a viewing (spec: properties, rule 7). */
  property_id: string | null;

  /** FK → inquiries. A call made on an inquiry, before or after conversion (AD-065). */
  inquiry_id?: string | null;

  /** How a logged call or email happened (AD-065); null on every other task. */
  channel?: TaskChannel | null;

  /** The viewing's property, when the list query embeds it. */
  property?: TaskProperty | null;

  /** In task lists: the task's viewing, or null (AD-073). A task with one completes through it. */
  viewing?: { id: string; status: 'scheduled' | 'done' | 'cancelled' | 'no_show' } | null;

  /** Today only: the phone a call task offers to call (spec phone-loop rule 1). */
  call_phone?: TaskCallPhone | null;

  /** Today only: the deal's status, for a call logged on a closed deal (rule 8). */
  opportunity_status?: string | null;

  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** What a task card shows of its property. */
export type TaskProperty = { id: string; code: number; address: string | null };

/** Task with joined opportunity data (for Today Screen). */
export interface TaskWithOpportunity extends Task {
  opportunity_title: string | null;
  opportunity_stage: string | null;
}

/**
 * Task with resolved author names from public.profiles (Slice 4.2).
 * Used in detail views and the activity timeline.
 */
export interface TaskWithProfiles extends Task {
  assignee_name: string | null;
  creator_name: string | null;
}

/** Input for creating a task. */
export interface CreateTaskInput {
  opportunity_id?: string | null;
  contact_id?: string | null;
  title: string;
  description?: string | null;
  task_type?: TaskType | null;
  due_at?: string | null;
  assigned_to?: string | null;
  /** Only on a viewing with an opportunity. */
  property_id?: string | null;
  /** A call back on an inquiry (AD-065). */
  inquiry_id?: string | null;
}

/** Input for completing a task (AD-014: outcome is required). */
export interface CompleteTaskInput {
  outcome: string;
}

/**
 * Input for the full "complete task → schedule next" workflow.
 * AD-014: Soft enforcement — the next step fields are optional
 * but the UI prominently prompts for them.
 */
export interface CompleteTaskWithNextInput {
  /** Required: what happened when this task was executed. */
  outcome: string;

  /** Optional: schedule a follow-up task. */
  next_task?: CreateTaskInput | null;

  /** Optional: advance the opportunity to a new stage. */
  new_stage_id?: string | null;
}

/** Input for editing a pending task. `due_at` is read in agency time. */
export type UpdateTaskInput = Partial<Pick<Task, 'title' | 'description' | 'task_type' | 'due_at' | 'assigned_to'>>;

/** Sprint 6.2: a preset (agency time) or an explicit due date. */
export type RescheduleTaskInput = { preset: ReschedulePreset } | { due_at: string };

/** Sprint 6.2: the optional reason is kept as the task's outcome. */
export type CancelTaskInput = { reason?: string | null };
