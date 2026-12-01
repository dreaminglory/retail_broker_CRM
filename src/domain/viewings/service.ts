import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { DEFAULT_AGENCY_TIMEZONE } from '@/lib/time/agency-day';
import { TaskRepository } from '@/domain/tasks/repository';
import type { Task } from '@/domain/tasks/types';
import { ViewingRepository, type ContactOption } from './repository';
import type { Viewing, ViewingWithAttendees } from './types';
import {
  cancelViewingSchema,
  completeViewingSchema,
  viewingSchemas,
  type CancelViewingInput,
  type CompleteViewingInput,
  type ScheduleViewing,
  type ScheduleViewingInput,
} from './validation';

export type ViewingServiceOptions = {
  /** The agency's timezone; times without an offset are read in it. */
  timezone?: string;
};

/** A key the viewing RPCs and triggers raise (`errors.viewing.deal_type`, `properties.errors.archived`). */
const I18N_KEY = /^[a-z]+(\.[a-z_]+)+$/i;

/** A failed viewing RPC as a DomainError: the i18n key it raised, else `errors.saveFailed`. */
export function viewingWriteFailure(error: { code?: string; message: string }): DomainError {
  if (error.code === 'P0001' && I18N_KEY.test(error.message)) return new DomainError(error.message);
  if (error.code === '23514' && error.message.includes('duration_minutes')) return new DomainError('validation.viewing_duration');
  return new DomainError('errors.saveFailed', `Failed to save viewing: ${error.message}`);
}

/**
 * Viewings (AD-073). Scheduling goes through `schedule_viewing`, which writes the link, the task,
 * the viewing and its attendees in one transaction; `TaskService` routes a `viewing` task with a
 * property here, so no other path writes one.
 */
export class ViewingService {
  private readonly repo: ViewingRepository;
  private readonly schemas: ReturnType<typeof viewingSchemas>;

  constructor(
    private readonly db: SupabaseClient,
    opts: ViewingServiceOptions = {},
  ) {
    this.repo = new ViewingRepository(db);
    this.schemas = viewingSchemas(opts.timezone ?? DEFAULT_AGENCY_TIMEZONE);
  }

  listForDeal(opportunityId: string, agencyId: string): Promise<ViewingWithAttendees[]> {
    return this.repo.listForDeal(opportunityId, agencyId);
  }

  listForProperty(propertyId: string, agencyId: string): Promise<ViewingWithAttendees[]> {
    return this.repo.listForProperty(propertyId, agencyId);
  }

  /** Who the schedule dialog offers: each deal's contacts as clients, each property's owners. */
  async attendeeOptions(
    agencyId: string,
    opportunityIds: string[],
    propertyIds: string[],
  ): Promise<{ clients: Record<string, ContactOption[]>; owners: Record<string, ContactOption[]> }> {
    const [clients, owners] = await Promise.all([
      this.repo.clientOptions([...new Set(opportunityIds)], agencyId),
      this.repo.ownerOptions([...new Set(propertyIds)], agencyId),
    ]);
    return { clients, owners };
  }

  findByTask(taskId: string, agencyId: string): Promise<Viewing | null> {
    return this.repo.findByTask(taskId, agencyId);
  }

  /** Validates the dialog's input (the time in agency time) and schedules the viewing. */
  async schedule(agencyId: string, input: ScheduleViewingInput): Promise<{ viewingId: string; task: Task }> {
    return this.scheduleParsed(agencyId, this.schemas.schedule.parse(input));
  }

  /** Schedules already-validated input (`scheduled_at` an ISO instant); returns the viewing and its task. */
  async scheduleParsed(agencyId: string, input: ScheduleViewing): Promise<{ viewingId: string; task: Task }> {
    const { data, error } = await this.db.rpc('schedule_viewing', {
      p_opportunity_id: input.opportunity_id,
      p_property_id: input.property_id,
      p_scheduled_at: input.scheduled_at,
      p_duration: input.duration_minutes,
      p_assigned_to: input.assigned_to,
      p_attendees: input.attendees,
      p_title: input.title,
    });
    if (error) throw viewingWriteFailure(error);

    const viewing = await this.repo.findById(data as string, agencyId);
    const task = viewing ? await new TaskRepository(this.db).findById(viewing.task_id, agencyId) : null;
    if (!viewing || !task) throw new DomainError('errors.saveFailed', 'The scheduled viewing was not found');
    return { viewingId: viewing.id, task };
  }

  /**
   * Completes the viewing of a task (FR-VIE-02): `complete_viewing` sets the viewing, then its
   * task with an outcome key; a done viewing marks the link viewed (L13). The follow-up task is the
   * caller's, created afterwards (soft, AD-014).
   */
  async completeTask(agencyId: string, taskId: string, input: CompleteViewingInput): Promise<Viewing> {
    const parsed = completeViewingSchema.parse(input);
    const viewing = await this.requireForTask(taskId, agencyId);
    const { error } = await this.db.rpc('complete_viewing', {
      p_viewing_id: viewing.id,
      p_status: parsed.status,
      p_interest: parsed.interest,
      p_feedback: parsed.feedback,
    });
    if (error) throw viewingWriteFailure(error);
    return (await this.repo.findById(viewing.id, agencyId))!;
  }

  /**
   * Cancels the scheduled viewing of a task and the task with it (`cancel_viewing`). Null when the
   * task has no scheduled viewing: the caller cancels it as a plain task (`TaskService.cancel`).
   */
  async cancelTask(agencyId: string, taskId: string, input: CancelViewingInput): Promise<Viewing | null> {
    const { reason } = cancelViewingSchema.parse(input);
    const viewing = await this.repo.findByTask(taskId, agencyId);
    if (viewing?.status !== 'scheduled') return null;
    const { error } = await this.db.rpc('cancel_viewing', { p_viewing_id: viewing.id, p_reason: reason });
    if (error) throw viewingWriteFailure(error);
    return (await this.repo.findById(viewing.id, agencyId))!;
  }

  private async requireForTask(taskId: string, agencyId: string): Promise<Viewing> {
    const viewing = await this.repo.findByTask(taskId, agencyId);
    if (!viewing) throw new DomainError('errors.not_found');
    return viewing;
  }
}
