/**
 * Task repository.
 * AD-005 (Sprint 1): Minimal task entity.
 * Sprint 2: Enhanced with Today Screen queries, at-risk detection,
 * and task_type support.
 * The next_action_at on Opportunity is maintained by DB trigger (FR-TSK-07).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { Task, CreateTaskInput, CompleteTaskInput, TaskChannel, TaskType } from './types';
import { callPhoneFor, type TaskCallPhone } from './call-phone';

/** Call tasks whose phones are loaded per request (a 36-char id each in the URL). */
const CALL_PHONE_CHUNK = 100;

/** Where a logged call and its next task hang (AD-065). */
export type CallScope = { opportunity_id?: string | null; contact_id?: string | null; inquiry_id?: string | null };

export interface TaskListOptions {
  opportunityId?: string;
  contactId?: string;
  assignedTo?: string;
  status?: 'pending' | 'completed' | 'cancelled' | 'all';
  taskType?: string;
  limit?: number;
  offset?: number;
}

/** Represents an active opportunity with no pending task. */
export interface AtRiskOpportunity {
  id: string;
  title: string;
  stage_name: string;
  type: string;
  temperature: string | null;
  assigned_to: string | null;
  updated_at: string;
  created_at: string;
}

/**
 * The row a write guarded by `status = 'pending'` returned. No row means someone
 * completed or cancelled the task after the service checked it.
 */
/** An i18n key a task trigger raises: `properties.errors.archived`, `errors.viewing.task_locked` (AD-073). */
const TRIGGER_KEY = /^([a-z]+\.errors|errors)(\.[a-z_]+)+$/i;

function pendingWriteResult(data: unknown, error: { code?: string; message: string } | null, verb: string): Task {
  if (error?.code === 'P0001' && TRIGGER_KEY.test(error.message)) throw new DomainError(error.message);
  if (error) throw new DomainError('errors.saveFailed', `Failed to ${verb} task: ${error.message}`);
  if (!data) throw new DomainError('errors.task_not_pending');
  return data as Task;
}

/** The viewing's property, embedded in task lists (spec: properties). */
const PROPERTY_EMBED = 'property:properties!fk_tasks_property(id, code, address)';

/** The task's viewing, if it has one (AD-073): such a task completes through the viewing. */
const VIEWING_EMBED = 'viewing:viewings!fk_viewings_task(id, status)';

/** PostgREST returns the reverse embed as a list (the FK isn't the unique key); a task has one. */
function withViewing<T extends { viewing?: unknown }>(row: T): T {
  const viewing = Array.isArray(row.viewing) ? (row.viewing[0] ?? null) : (row.viewing ?? null);
  return { ...row, viewing };
}

/** Today's call tasks: who to call and on which number (spec phone-loop rule 1). */
const CALL_PHONE_EMBED =
  'contact:contacts!tasks_contact_id_fkey(display_name, contact_methods(type, value, is_primary)), inquiry:inquiries!fk_tasks_inquiry(caller_name, caller_phone)';
/** Inside the opportunities embed: the deal's primary contact, for tasks with no contact. */
const DEAL_CONTACT_EMBED =
  'primary_contact:contacts!opportunities_primary_contact_id_fkey(display_name, contact_methods(type, value, is_primary))';

/** A failed task insert: the i18n keys the task triggers raise (rule 8, AD-032), else saveFailed. */
function createFailure(error: { code?: string; message: string }): DomainError {
  if (error.code === 'P0001' && TRIGGER_KEY.test(error.message)) return new DomainError(error.message);
  return new DomainError('errors.saveFailed', `Failed to create task: ${error.message}`);
}

export class TaskRepository {
  constructor(private readonly db: SupabaseClient) {}

  async findAll(agencyId: string, opts: TaskListOptions = {}): Promise<Task[]> {
    const {
      opportunityId,
      contactId,
      assignedTo,
      status = 'pending',
      taskType,
      limit = 50,
      offset = 0,
    } = opts;

    let query = this.db
      .from('tasks')
      .select(`*, ${PROPERTY_EMBED}, ${VIEWING_EMBED}`)
      .eq('agency_id', agencyId)
      .order('due_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1);

    if (status !== 'all') {
      query = query.eq('status', status);
    }
    if (opportunityId) {
      query = query.eq('opportunity_id', opportunityId);
    }
    if (contactId) {
      query = query.eq('contact_id', contactId);
    }
    if (assignedTo) {
      query = query.eq('assigned_to', assignedTo);
    }
    if (taskType) {
      query = query.eq('task_type', taskType);
    }

    const { data, error } = await query;
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch tasks: ${error.message}`);
    return ((data ?? []) as Task[]).map(withViewing);
  }

  async findById(id: string, agencyId: string): Promise<Task | null> {
    const { data, error } = await this.db
      .from('tasks')
      .select('*')
      .eq('id', id)
      .eq('agency_id', agencyId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw new DomainError('errors.loadFailed', `Failed to fetch task: ${error.message}`);
    }
    return data as Task;
  }

  // ── Today Screen Queries ─────────────────────────────────────────────────

  /**
   * Pending tasks due in the half-open range [from, before), soonest first.
   * Today's sections come from `getTodayWindows`, so each task is in one only.
   */
  /** Due times only of pending tasks in a range: the week strip's dots (plan work-views answer 3). */
  async findPendingDueAts(agencyId: string, range: { from: string; before: string }, assignedTo?: string): Promise<string[]> {
    let query = this.db
      .from('tasks')
      .select('due_at')
      .eq('agency_id', agencyId)
      .eq('status', 'pending')
      .gte('due_at', range.from)
      .lt('due_at', range.before);
    if (assignedTo) query = query.eq('assigned_to', assignedTo);

    const { data, error } = await query;
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch tasks: ${error.message}`);
    return (data ?? []).map((row) => row.due_at as string);
  }

  async findPendingDue(
    agencyId: string,
    range: { from?: string; before: string },
    assignedTo?: string
  ): Promise<Task[]> {
    let query = this.db
      .from('tasks')
      .select(`*, opportunities(title, status, stages(name)), ${PROPERTY_EMBED}, ${VIEWING_EMBED}`)
      .eq('agency_id', agencyId)
      .eq('status', 'pending')
      .lt('due_at', range.before)
      .order('due_at', { ascending: true });

    if (range.from) {
      query = query.gte('due_at', range.from);
    }
    if (assignedTo) {
      query = query.eq('assigned_to', assignedTo);
    }

    const { data, error } = await query;
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch tasks: ${error.message}`);

    const rows = (data ?? []) as Array<Task & { opportunities?: { title: string; status: string; stages?: { name: string } | null } | null }>;
    const phones = await this.findCallPhones(
      agencyId,
      rows.filter((row) => row.task_type === 'call').map((row) => row.id)
    );

    // Map joined fields to flat TaskWithOpportunity structure
    return rows.map((row) => ({
      ...withViewing(row),
      opportunity_title: row.opportunities?.title ?? null,
      opportunity_stage: row.opportunities?.stages?.name ?? null,
      opportunity_status: row.opportunities?.status ?? null,
      call_phone: phones.get(row.id) ?? null,
      opportunities: undefined,
    })) as Task[];
  }

  /**
   * The phone each call task offers (spec phone-loop rule 1). Only call tasks need contact
   * methods, so they are loaded for those ids alone, 100 at a time to keep the URL short.
   */
  private async findCallPhones(agencyId: string, taskIds: string[]): Promise<Map<string, TaskCallPhone | null>> {
    const phones = new Map<string, TaskCallPhone | null>();
    for (let i = 0; i < taskIds.length; i += CALL_PHONE_CHUNK) {
      const { data, error } = await this.db
        .from('tasks')
        .select(`id, opportunities(${DEAL_CONTACT_EMBED}), ${CALL_PHONE_EMBED}`)
        .eq('agency_id', agencyId)
        .in('id', taskIds.slice(i, i + CALL_PHONE_CHUNK));
      if (error) throw new DomainError('errors.loadFailed', `Failed to fetch call phones: ${error.message}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const row of (data ?? []) as any[]) {
        phones.set(row.id, callPhoneFor({ contact: row.contact, dealContact: row.opportunities?.primary_contact, inquiry: row.inquiry }));
      }
    }
    return phones;
  }

  /**
   * At-risk opportunities: active opportunities assigned to the user
   * that have NO pending task (next_action_at IS NULL).
   */
  async findAtRiskOpportunities(agencyId: string, assignedTo?: string): Promise<AtRiskOpportunity[]> {
    let query = this.db
      .from('opportunities')
      .select('id, title, type, temperature, assigned_to, updated_at, created_at, stages!inner(name)')
      .eq('agency_id', agencyId)
      .eq('status', 'active')
      .is('next_action_at', null);

    if (assignedTo) {
      query = query.eq('assigned_to', assignedTo);
    }

    query = query.order('updated_at', { ascending: true });

    const { data, error } = await query;
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch at-risk opportunities: ${error.message}`);

    // Map the joined stage name
    return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: row.id as string,
      title: row.title as string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      stage_name: (row.stages as any)?.name ?? 'Unknown',
      type: row.type as string,
      temperature: row.temperature as string | null,
      assigned_to: row.assigned_to as string | null,
      updated_at: row.updated_at as string,
      created_at: row.created_at as string,
    }));
  }

  // ── Mutations ──────────────────────────────────────────────────────────────

  /** Pending tasks of anyone per deal; deals with none are left out (spec phone-loop rule 7). */
  async countPendingByOpportunity(agencyId: string, opportunityIds: string[]): Promise<Record<string, number>> {
    if (opportunityIds.length === 0) return {};
    const { data, error } = await this.db
      .from('tasks')
      .select('opportunity_id')
      .eq('agency_id', agencyId)
      .eq('status', 'pending')
      .in('opportunity_id', opportunityIds);
    if (error) throw new DomainError('errors.loadFailed', `Failed to count pending tasks: ${error.message}`);
    const counts: Record<string, number> = {};
    for (const row of data ?? []) counts[row.opportunity_id] = (counts[row.opportunity_id] ?? 0) + 1;
    return counts;
  }

  async create(agencyId: string, userId: string, input: CreateTaskInput): Promise<Task> {
    const { data, error } = await this.db
      .from('tasks')
      .insert({
        agency_id: agencyId,
        opportunity_id: input.opportunity_id ?? null,
        contact_id: input.contact_id ?? null,
        title: input.title,
        description: input.description ?? null,
        task_type: input.task_type ?? null,
        due_at: input.due_at ?? null,
        assigned_to: input.assigned_to ?? null,
        property_id: input.property_id ?? null,
        inquiry_id: input.inquiry_id ?? null,
        status: 'pending',
        created_by: userId,
      })
      .select()
      .single();

    if (error) throw createFailure(error);
    return data as Task;
  }

  async update(
    id: string,
    agencyId: string,
    input: Partial<Pick<Task, 'title' | 'description' | 'task_type' | 'due_at' | 'assigned_to'>>
  ): Promise<Task> {
    const { data, error } = await this.db
      .from('tasks')
      .update({
        ...(input.title !== undefined && { title: input.title }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.task_type !== undefined && { task_type: input.task_type }),
        ...(input.due_at !== undefined && { due_at: input.due_at }),
        ...(input.assigned_to !== undefined && { assigned_to: input.assigned_to }),
      })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .eq('status', 'pending') // Guard: only a pending task can be edited (Sprint 6.2)
      .select()
      .maybeSingle();

    return pendingWriteResult(data, error, 'update');
  }

  /**
   * Completes a task. Sets status → 'completed', completed_at → now, stores outcome.
   * The DB trigger sync_opportunity_next_action updates the parent opportunity's
   * next_action_at automatically (FR-TSK-07).
   */
  async complete(
    id: string,
    agencyId: string,
    input: CompleteTaskInput & { channel?: TaskChannel }
  ): Promise<Task> {
    const { data, error } = await this.db
      .from('tasks')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
        outcome: input.outcome,
        ...(input.channel && { channel: input.channel }),
      })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .eq('status', 'pending') // Guard: can only complete a pending task
      .select()
      .maybeSingle();

    return pendingWriteResult(data, error, 'complete');
  }

  /**
   * My earliest pending task of a type on a deal or an inquiry (spec phone-loop rule 6):
   * the call the post-call prompt completes. Never another member's.
   */
  async findEarliestPendingOf(
    agencyId: string,
    assignedTo: string,
    taskType: TaskType,
    on: { opportunityId?: string | null; inquiryId?: string | null }
  ): Promise<Task | null> {
    // Ids come from a validated uuid or the database, so the filter string is safe.
    const scopes = [
      on.opportunityId && `opportunity_id.eq.${on.opportunityId}`,
      on.inquiryId && `inquiry_id.eq.${on.inquiryId}`,
    ].filter(Boolean);
    if (scopes.length === 0) return null;

    const { data, error } = await this.db
      .from('tasks')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('status', 'pending')
      .eq('task_type', taskType)
      .eq('assigned_to', assignedTo)
      .or(scopes.join(','))
      .order('due_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch the pending call: ${error.message}`);
    return (data as Task | null) ?? null;
  }

  /**
   * A logged call and its optional next task in one multi-row insert, which PostgREST runs as
   * one statement, so both land or neither does (AD-065).
   */
  async insertCallLog(
    agencyId: string,
    userId: string,
    call: CallScope & { title: string; task_type: TaskType; channel: TaskChannel; outcome: string; assigned_to: string },
    next: (CallScope & { title: string; due_at: string; assigned_to: string }) | null,
    now: Date = new Date()
  ): Promise<{ call: Task; next?: Task }> {
    const scope = (s: CallScope) => ({
      agency_id: agencyId,
      opportunity_id: s.opportunity_id ?? null,
      contact_id: s.contact_id ?? null,
      inquiry_id: s.inquiry_id ?? null,
      created_by: userId,
    });
    // Every row carries every column: a multi-row insert fills missing ones with NULL.
    const rows = [
      {
        ...scope(call),
        title: call.title,
        task_type: call.task_type,
        channel: call.channel,
        outcome: call.outcome,
        assigned_to: call.assigned_to,
        status: 'completed',
        completed_at: now.toISOString(),
        due_at: null,
      },
      ...(next
        ? [{
            ...scope(next),
            title: next.title,
            task_type: 'call',
            channel: null,
            outcome: null,
            assigned_to: next.assigned_to,
            status: 'pending',
            completed_at: null,
            due_at: next.due_at,
          }]
        : []),
    ];

    const { data, error } = await this.db.from('tasks').insert(rows).select();
    if (error) throw createFailure(error);
    const saved = (data ?? []) as Task[];
    const logged = saved.find((t) => t.status === 'completed');
    if (!logged) throw new DomainError('errors.saveFailed', 'The call log insert returned no completed task');
    return { call: logged, next: saved.find((t) => t.status === 'pending') };
  }

  /** Cancels a pending task. The optional reason is kept as its `outcome`. */
  async cancel(id: string, agencyId: string, reason: string | null): Promise<Task> {
    const { data, error } = await this.db
      .from('tasks')
      .update({ status: 'cancelled', outcome: reason })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .eq('status', 'pending') // Guard: can only cancel a pending task
      .select()
      .maybeSingle();

    return pendingWriteResult(data, error, 'cancel');
  }
}
