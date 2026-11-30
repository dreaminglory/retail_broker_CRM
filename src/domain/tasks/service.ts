/**
 * Task service.
 * Validates inputs and enforces task lifecycle rules.
 * Sprint 2: Enhanced with "complete → schedule next" workflow (AD-014),
 * Today Screen query methods, and task_type support.
 * Sprint 6.2: due dates are read in agency time; edit, reschedule, cancel
 * and complete work on pending tasks only.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { TaskRepository } from './repository';
import { MemberRepository } from '@/domain/members/repository';
import type { AtRiskOpportunity } from './repository';
import type {
  Task,
  CreateTaskInput,
  CompleteTaskWithNextInput,
  CancelTaskInput,
  TaskChannel,
  RescheduleTaskInput,
  UpdateTaskInput,
} from './types';
import { cancelTaskSchema, taskSchemas, type TaskSchemas } from './validation';
import { rescheduleDueAt } from './reschedule';
import type { TaskListOptions } from './repository';
import { DomainError } from '@/lib/errors';
import { ViewingService } from '@/domain/viewings/service';
import { VIEWING_DEFAULT_DURATION } from '@/domain/viewings/validation';
import { agencyDayRange, bucketByAgencyDay, DEFAULT_AGENCY_TIMEZONE, getTodayWindows } from '@/lib/time/agency-day';

export type TaskServiceOptions = {
  /** The agency's timezone; due dates without an offset are read in it. */
  timezone?: string;
};

export class TaskService {
  private readonly repo: TaskRepository;
  private readonly db: SupabaseClient;
  private readonly timezone: string;
  private readonly schemas: TaskSchemas;

  constructor(db: SupabaseClient, opts: TaskServiceOptions = {}) {
    this.db = db;
    this.repo = new TaskRepository(db);
    this.timezone = opts.timezone ?? DEFAULT_AGENCY_TIMEZONE;
    this.schemas = taskSchemas(this.timezone);
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  async list(agencyId: string, opts?: TaskListOptions): Promise<Task[]> {
    return this.repo.findAll(agencyId, opts);
  }

  /** Convenience: list pending tasks for a specific opportunity. */
  async listForOpportunity(opportunityId: string, agencyId: string): Promise<Task[]> {
    return this.repo.findAll(agencyId, { opportunityId, status: 'pending' });
  }

  async getById(id: string, agencyId: string): Promise<Task | null> {
    return this.repo.findById(id, agencyId);
  }

  // ── Today Screen Queries ─────────────────────────────────────────────────

  /**
   * The Today task sections, each task in exactly one (agency time):
   * overdue (due before now), due today (now to midnight), upcoming (next 3 days).
   */
  async listToday(agencyId: string, assignedTo?: string): Promise<{ overdue: Task[]; dueToday: Task[]; upcoming: Task[] }> {
    const w = getTodayWindows(this.timezone);
    const [overdue, dueToday, upcoming] = await Promise.all([
      this.repo.findPendingDue(agencyId, { before: w.overdueBefore }, assignedTo),
      this.repo.findPendingDue(agencyId, w.dueToday, assignedTo),
      this.repo.findPendingDue(agencyId, w.upcoming, assignedTo),
    ]);
    return { overdue, dueToday, upcoming };
  }

  /**
   * Pending tasks per agency day for the seven days from `from` (`YYYY-MM-DD`): the week strip
   * (spec work-views rule 9). One query for due times, bucketed in agency time.
   */
  async listWeek(agencyId: string, from: string, assignedTo?: string): Promise<{ date: string; count: number }[]> {
    const dueAts = await this.repo.findPendingDueAts(agencyId, agencyDayRange(from, this.timezone, 7), assignedTo);
    return bucketByAgencyDay(dueAts, this.timezone, from);
  }

  /** Pending tasks due on one agency day, as `listToday` shapes them: a day picked on the strip. */
  async listDay(agencyId: string, day: string, assignedTo?: string): Promise<Task[]> {
    return this.repo.findPendingDue(agencyId, agencyDayRange(day, this.timezone), assignedTo);
  }

  /** Active opportunities with no pending task. */
  async listAtRisk(agencyId: string, assignedTo?: string): Promise<AtRiskOpportunity[]> {
    return this.repo.findAtRiskOpportunities(agencyId, assignedTo);
  }

  // ── Mutations ─────────────────────────────────────────────────────────────

  /** Pending tasks of anyone per deal, for the post-call rule 7 warning (spec phone-loop). */
  async pendingCounts(agencyId: string, opportunityIds: string[]): Promise<Record<string, number>> {
    return this.repo.countPendingByOpportunity(agencyId, [...new Set(opportunityIds)]);
  }

  /** Creates a new pending task after validation. */
  async create(
    agencyId: string,
    userId: string,
    input: CreateTaskInput
  ): Promise<Task> {
    const parsed = this.schemas.create.parse(input) as CreateTaskInput;
    
    // Automatically inherit assigned_to from the opportunity if not provided
    if (!parsed.assigned_to && parsed.opportunity_id) {
      const { data, error } = await this.db
        .from('opportunities')
        .select('assigned_to')
        .eq('id', parsed.opportunity_id)
        .eq('agency_id', agencyId)
        .maybeSingle();
      if (error) throw new DomainError('errors.loadFailed', `Failed to fetch the task's opportunity: ${error.message}`);
      if (data?.assigned_to) {
        parsed.assigned_to = data.assigned_to;
      }
    }

    return this.createTask(agencyId, userId, parsed);
  }

  /**
   * A `viewing` task with a deal and a property is a viewing (AD-073): it goes through
   * `schedule_viewing` with the default duration and attendees, so no path writes one apart from
   * its viewing. Any other task is inserted as it is.
   */
  private async createTask(agencyId: string, userId: string, input: CreateTaskInput): Promise<Task> {
    if (input.task_type !== 'viewing' || !input.property_id || !input.opportunity_id) {
      return this.repo.create(agencyId, userId, input);
    }
    if (!input.due_at) throw new DomainError('errors.viewing.needs_time');
    const { task } = await new ViewingService(this.db, { timezone: this.timezone }).scheduleParsed(agencyId, {
      opportunity_id: input.opportunity_id,
      property_id: input.property_id,
      title: input.title.trim(),
      scheduled_at: input.due_at,
      duration_minutes: VIEWING_DEFAULT_DURATION,
      assigned_to: input.assigned_to ?? userId,
      attendees: null,
    });
    return task;
  }

  /** Edits a pending task (title, description, task_type, due_at, assigned_to). */
  async update(id: string, agencyId: string, input: UpdateTaskInput): Promise<Task> {
    const parsed = this.schemas.update.parse(input);
    await this.getPending(id, agencyId);
    return this.repo.update(id, agencyId, parsed);
  }

  /**
   * Gives a pending task to another active member (Exceptions "Owner deactivated", rule 12): a
   * left-behind task that doesn't move with any deal, inquiry or property (AD-068).
   */
  async reassign(id: string, agencyId: string, assignedTo: string): Promise<Task> {
    await this.getPending(id, agencyId);
    if (!(await new MemberRepository(this.db).isActiveMember(agencyId, assignedTo))) {
      throw new DomainError('errors.assignee_not_member');
    }
    return this.repo.update(id, agencyId, { assigned_to: assignedTo });
  }

  /**
   * Moves a pending task's due date to a preset (agency time) or a given date.
   * The trigger sync_opportunity_next_action recomputes next_action_at.
   */
  async reschedule(id: string, agencyId: string, input: RescheduleTaskInput): Promise<Task> {
    const due_at =
      'preset' in input
        ? rescheduleDueAt(this.schemas.reschedulePreset.parse(input).preset, this.timezone).toISOString()
        : this.schemas.rescheduleDate.parse(input).due_at;
    await this.getPending(id, agencyId);
    return this.repo.update(id, agencyId, { due_at });
  }

  /**
   * Full "complete → schedule next" workflow (AD-014).
   * 1. Validates the combined input
   * 2. Completes the current task with the outcome
   * 3. Optionally creates the next task on the same opportunity
   * 4. Optionally advances the opportunity to a new stage
   *
   * Soft enforcement: next_task and new_stage_id are optional.
   */
  async completeWithNext(
    id: string,
    agencyId: string,
    userId: string,
    input: CompleteTaskWithNextInput,
    /** Set by the call log only (AD-065): how the call happened. */
    opts: { channel?: TaskChannel } = {}
  ): Promise<{ completedTask: Task; nextTask?: Task }> {
    const parsed = this.schemas.completeWithNext.parse(input);
    await this.getPending(id, agencyId);

    // 1. Complete the current task
    const completedTask = await this.repo.complete(id, agencyId, {
      outcome: parsed.outcome,
      channel: opts.channel,
    });

    let nextTask: Task | undefined;

    // 2. Optionally create the next task
    if (parsed.next_task) {
      // Inherit the opportunity and assigned_to from the completed task
      const nextInput: CreateTaskInput = {
        ...(parsed.next_task as CreateTaskInput),
        opportunity_id: parsed.next_task.opportunity_id ?? completedTask.opportunity_id,
        assigned_to: parsed.next_task.assigned_to ?? completedTask.assigned_to,
      };
      nextTask = await this.createTask(agencyId, userId, nextInput);
    }

    // 3. Optionally change the opportunity stage
    if (parsed.new_stage_id && completedTask.opportunity_id) {
      await this.db
        .from('opportunities')
        .update({ stage_id: parsed.new_stage_id })
        .eq('id', completedTask.opportunity_id)
        .eq('agency_id', agencyId);
    }

    return { completedTask, nextTask };
  }

  /** Cancels a pending task, keeping the optional reason as its outcome. */
  async cancel(id: string, agencyId: string, input: CancelTaskInput): Promise<Task> {
    const { reason } = cancelTaskSchema.parse(input);
    const task = await this.getPending(id, agencyId);
    // A scheduled viewing's task is cancelled with its viewing (cancel_viewing, AD-073): the reason
    // goes on the viewing, the task gets the outcome key.
    if (task.task_type === 'viewing') {
      const cancelled = await new ViewingService(this.db, { timezone: this.timezone }).cancelTask(agencyId, id, { reason });
      if (cancelled) return (await this.repo.findById(id, agencyId))!;
    }
    return this.repo.cancel(id, agencyId, reason ?? null);
  }

  /** Completed and cancelled tasks are final (Sprint 6.2). */
  private async getPending(id: string, agencyId: string): Promise<Task> {
    const task = await this.repo.findById(id, agencyId);
    if (!task) throw new DomainError('errors.task_not_found');
    if (task.status !== 'pending') throw new DomainError('errors.task_not_pending');
    return task;
  }
}
