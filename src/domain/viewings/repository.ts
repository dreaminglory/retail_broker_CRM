import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { MAX_VIEWING_MINUTES, VIEWING_LOOKAHEAD_HOURS, type CurrentViewingRow } from './current';

const MINUTE_MS = 60_000;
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

/** A contact the schedule dialog offers as an attendee. */
export type ContactOption = { contact_id: string; name: string };

const SELECT =
  '*, attendees:viewing_attendees!fk_viewing_attendees_viewing(id, viewing_id, contact_id, user_id, role, contact:contacts!fk_viewing_attendees_contact(display_name))';

/**
 * Viewing reads (AD-073). Writes go through the `schedule_viewing`, `complete_viewing` and
 * `cancel_viewing` RPCs (ViewingService) and the task sync trigger, never through this class.
 * Every read filters by agency as well as RLS.
 */
export class ViewingRepository {
  constructor(private readonly db: SupabaseClient) {}

  /**
   * "На оглед до …" (property-deals Task 15): the member's scheduled viewings that are running at
   * `now` or start within the lookahead, oldest first. One query on idx_viewings_agency_scheduled:
   * starts from 4 hours back (the longest a viewing runs) to `now` + the lookahead. The layout
   * loads them once; `onViewingUntil` and `nextChangeAt` turn the chip on and off from them.
   */
  async aroundNowFor(userId: string, agencyId: string, now: Date = new Date()): Promise<CurrentViewingRow[]> {
    const { data, error } = await this.db
      .from('viewings')
      .select('scheduled_at, duration_minutes, status')
      .eq('agency_id', agencyId)
      .eq('assigned_to', userId)
      .eq('status', 'scheduled')
      .gt('scheduled_at', new Date(now.getTime() - MAX_VIEWING_MINUTES * MINUTE_MS).toISOString())
      .lt('scheduled_at', new Date(now.getTime() + VIEWING_LOOKAHEAD_HOURS * 60 * MINUTE_MS).toISOString())
      .order('scheduled_at', { ascending: true });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch the member's viewings: ${error.message}`);
    return (data ?? []) as CurrentViewingRow[];
  }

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

  async findById(id: string, agencyId: string): Promise<Viewing | null> {
    const { data, error } = await this.db.from('viewings').select('*').eq('agency_id', agencyId).eq('id', id).maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch viewing: ${error.message}`);
    return (data as Viewing | null) ?? null;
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

  /**
   * The contacts each deal brings to a viewing as clients: its primary contact first, then its
   * participants. One query for all the deals.
   */
  async clientOptions(opportunityIds: string[], agencyId: string): Promise<Record<string, ContactOption[]>> {
    if (opportunityIds.length === 0) return {};
    const { data, error } = await this.db
      .from('opportunities')
      .select(
        'id, primary:contacts!opportunities_primary_contact_id_fkey(id, display_name), participants:opportunity_participants(contact:contacts!opportunity_participants_contact_id_fkey(id, display_name))',
      )
      .eq('agency_id', agencyId)
      .in('id', opportunityIds);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch viewing clients: ${error.message}`);

    type Row = {
      id: string;
      primary: { id: string; display_name: string | null } | null;
      participants: { contact: { id: string; display_name: string | null } | null }[];
    };
    const options: Record<string, ContactOption[]> = {};
    for (const row of (data ?? []) as unknown as Row[]) {
      const contacts = [row.primary, ...row.participants.map((p) => p.contact)].filter((c): c is NonNullable<typeof c> => !!c);
      options[row.id] = contacts
        .filter((c, i) => contacts.findIndex((other) => other.id === c.id) === i)
        .map((c) => ({ contact_id: c.id, name: c.display_name ?? '' }));
    }
    return options;
  }

  /** The open owner-side parties (owner, co-owner, representative) of each property, who may attend. */
  async ownerOptions(propertyIds: string[], agencyId: string): Promise<Record<string, ContactOption[]>> {
    if (propertyIds.length === 0) return {};
    const { data, error } = await this.db
      .from('property_parties')
      .select('property_id, contact:contacts!fk_property_parties_contact(id, display_name)')
      .eq('agency_id', agencyId)
      .in('property_id', propertyIds)
      .in('role', ['owner', 'co_owner', 'representative'])
      .is('ended_at', null)
      .order('created_at');
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch property owners: ${error.message}`);

    const options: Record<string, ContactOption[]> = {};
    for (const row of (data ?? []) as unknown as { property_id: string; contact: { id: string; display_name: string | null } | null }[]) {
      if (!row.contact) continue;
      (options[row.property_id] ??= []).push({ contact_id: row.contact.id, name: row.contact.display_name ?? '' });
    }
    return options;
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
