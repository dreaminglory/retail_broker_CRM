import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { Viewing, ViewingAttendee, ViewingAttendeeRole, ViewingWithAttendees } from './types';

type AttendeeRow = {
  id: string;
  viewing_id: string;
  contact_id: string | null;
  user_id: string | null;
  role: ViewingAttendeeRole;
  contact: { display_name: string | null } | null;
};

type ViewingRow = Viewing & { attendees: AttendeeRow[] };

const SELECT =
  '*, attendees:viewing_attendees!fk_viewing_attendees_viewing(id, viewing_id, contact_id, user_id, role, contact:contacts!fk_viewing_attendees_contact(display_name))';

/**
 * Viewing reads (AD-073). Writes go through the `schedule_viewing`, `complete_viewing` and
 * `cancel_viewing` RPCs (ViewingService) and the task sync trigger, never through this class.
 * Every read filters by agency as well as RLS.
 */
export class ViewingRepository {
  constructor(private readonly db: SupabaseClient) {}

  /** A deal's viewings, newest first, with attendee names: one query plus one for member names. */
  async listForDeal(opportunityId: string, agencyId: string): Promise<ViewingWithAttendees[]> {
    const { data, error } = await this.db
      .from('viewings')
      .select(SELECT)
      .eq('agency_id', agencyId)
      .eq('opportunity_id', opportunityId)
      .order('scheduled_at', { ascending: false });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch viewings: ${error.message}`);
    return this.withNames((data ?? []) as ViewingRow[]);
  }

  /** A property's viewings across deals, newest first, with attendee names. */
  async listForProperty(propertyId: string, agencyId: string): Promise<ViewingWithAttendees[]> {
    const { data, error } = await this.db
      .from('viewings')
      .select(SELECT)
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .order('scheduled_at', { ascending: false });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch viewings: ${error.message}`);
    return this.withNames((data ?? []) as ViewingRow[]);
  }

  /** The viewing of a task, if it has one (the completion dialog routes on this). */
  async findByTask(taskId: string, agencyId: string): Promise<Viewing | null> {
    const { data, error } = await this.db
      .from('viewings')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('task_id', taskId)
      .maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch viewing: ${error.message}`);
    return (data as Viewing | null) ?? null;
  }

  /** Member attendees have no join to `profiles` (they reference auth.users): one lookup for all. */
  private async withNames(rows: ViewingRow[]): Promise<ViewingWithAttendees[]> {
    const userIds = [...new Set(rows.flatMap((v) => v.attendees.map((a) => a.user_id).filter((id): id is string => !!id)))];
    const names = new Map<string, string | null>();
    if (userIds.length > 0) {
      const { data, error } = await this.db.from('profiles').select('id, display_name').in('id', userIds);
      if (error) throw new DomainError('errors.loadFailed', `Failed to fetch attendee names: ${error.message}`);
      for (const p of data ?? []) names.set(p.id, p.display_name || null);
    }
    return rows.map(({ attendees, ...viewing }) => ({
      ...viewing,
      attendees: attendees.map(
        ({ contact, ...a }): ViewingAttendee => ({
          ...a,
          name: a.contact_id ? (contact?.display_name ?? null) : (names.get(a.user_id!) ?? null),
        }),
      ),
    }));
  }
}
