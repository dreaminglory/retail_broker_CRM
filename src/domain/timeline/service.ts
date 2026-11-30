import { DomainError } from '@/lib/errors';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  TimelineEntry,
  TimelineNote,
  TimelineTask,
  TimelineAudit,
  TimelineInquiry,
  AuthorInfo,
} from './types';
import { ProfileRepository } from '@/domain/profiles/repository';
import type { Profile } from '@/domain/profiles/types';
import type { AuditLogEntry } from '@/domain/audit/types';
import { hiddenOnTimeline, taskHiddenOnTimeline } from './audit-event';

/** Tasks with their viewing, so a task its viewing stands for stays off the timeline (AD-073). */
const TASK_SELECT = '*, viewing:viewings!fk_viewings_task(id, migrated)';

/**
 * Most inquiries read for one deal. A deal has a handful, and they are sorted by each entry's own
 * date (the join date for a joined one) before the page is cut, so this is a safety cap, not a window.
 */
const DEAL_INQUIRY_CAP = 100;

/**
 * Builds a fallback AuthorInfo when a user UUID is present but the
 * profile row cannot be found (e.g., deleted user).
 */
export function fallbackAuthor(userId: string): AuthorInfo {
  return { id: userId, email: '', display_name: userId.substring(0, 8) };
}

/**
 * Resolves a profile to an AuthorInfo object.
 * Falls back to email prefix if display_name is empty.
 */
export function profileToAuthor(profile: Profile): AuthorInfo {
  return {
    id: profile.id,
    email: profile.email,
    display_name: profile.display_name || profile.email.split('@')[0],
  };
}

export class TimelineService {
  private readonly profileRepo: ProfileRepository;

  constructor(private readonly db: SupabaseClient) {
    this.profileRepo = new ProfileRepository(db);
  }

  async getContactTimeline(
    contactId: string,
    agencyId: string,
    limit = 20,
    offset = 0
  ): Promise<TimelineEntry[]> {
    // 1. Find linked opportunities
    const { data: opps, error: oppsError } = await this.db
      .from('opportunities')
      .select('id')
      .eq('agency_id', agencyId)
      .eq('primary_contact_id', contactId);

    if (oppsError) throw new DomainError('errors.loadFailed', `Timeline opportunities fetch failed: ${oppsError.message}`);

    const { data: participants, error: participantsError } = await this.db
      .from('opportunity_participants')
      .select('opportunity_id')
      .eq('agency_id', agencyId)
      .eq('contact_id', contactId);

    if (participantsError) throw new DomainError('errors.loadFailed', `Timeline participants fetch failed: ${participantsError.message}`);

    const oppIds = new Set<string>();
    opps?.forEach((o) => oppIds.add(o.id));
    participants?.forEach((p) => oppIds.add(p.opportunity_id));
    const oppIdsArray = Array.from(oppIds);

    // 2. Fetch Notes
    let notesQuery = this.db
      .from('notes')
      .select('*')
      .eq('agency_id', agencyId);

    if (oppIdsArray.length > 0) {
      notesQuery = notesQuery.or(
        `contact_id.eq.${contactId},opportunity_id.in.(${oppIdsArray.join(',')})`
      );
    } else {
      notesQuery = notesQuery.eq('contact_id', contactId);
    }

    const { data: notesData, error: notesError } = await notesQuery
      .order('created_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (notesError) throw new DomainError('errors.loadFailed', `Timeline notes fetch failed: ${notesError.message}`);

    // 3. Fetch Tasks
    let tasksQuery = this.db
      .from('tasks')
      .select(TASK_SELECT)
      .eq('agency_id', agencyId);

    if (oppIdsArray.length > 0) {
      tasksQuery = tasksQuery.or(
        `contact_id.eq.${contactId},opportunity_id.in.(${oppIdsArray.join(',')})`
      );
    } else {
      tasksQuery = tasksQuery.eq('contact_id', contactId);
    }

    const { data: tasksData, error: tasksError } = await tasksQuery
      .order('created_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (tasksError) throw new DomainError('errors.loadFailed', `Timeline tasks fetch failed: ${tasksError.message}`);

    // 4. Fetch Audit Log
    let auditQuery = this.db
      .from('audit_log')
      .select('*')
      .eq('agency_id', agencyId);

    if (oppIdsArray.length > 0) {
      auditQuery = auditQuery.or(
        `and(entity_type.eq.contact,entity_id.eq.${contactId}),and(entity_type.eq.opportunity,entity_id.in.(${oppIdsArray.join(',')}))`
      );
    } else {
      auditQuery = auditQuery.eq('entity_type', 'contact').eq('entity_id', contactId);
    }

    const { data: auditData, error: auditError } = await auditQuery
      .order('performed_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (auditError) throw new DomainError('errors.loadFailed', `Timeline audit fetch failed: ${auditError.message}`);

    // 5. Fetch Inquiries
    const { data: inquiriesData, error: inquiriesError } = await this.db
      .from('inquiries')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('contact_id', contactId)
      .order('received_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (inquiriesError) throw new DomainError('errors.loadFailed', `Timeline inquiries fetch failed: ${inquiriesError.message}`);

    // 6. Batch-resolve all author UUIDs from profiles in a single query
    const profilesMap = await this.resolveAuthors(
      notesData ?? [],
      tasksData ?? [],
      auditData ?? []
    );

    return this.mergeAndSort(
      this.enrichNotes(notesData ?? [], profilesMap),
      this.enrichTasks(tasksData ?? [], profilesMap),
      this.enrichAudits(auditData ?? [], profilesMap),
      inquiriesData as TimelineInquiry[],
      limit,
      offset
    );
  }

  async getOpportunityTimeline(
    opportunityId: string,
    agencyId: string,
    limit = 20,
    offset = 0
  ): Promise<TimelineEntry[]> {
    const { data: notesData, error: notesError } = await this.db
      .from('notes')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('opportunity_id', opportunityId)
      .order('created_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (notesError) throw new DomainError('errors.loadFailed', `Timeline notes fetch failed: ${notesError.message}`);

    const { data: tasksData, error: tasksError } = await this.db
      .from('tasks')
      .select(TASK_SELECT)
      .eq('agency_id', agencyId)
      .eq('opportunity_id', opportunityId)
      .order('created_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (tasksError) throw new DomainError('errors.loadFailed', `Timeline tasks fetch failed: ${tasksError.message}`);

    // A seller or landlord deal shows the offers and the mandates on its subject property
    // (AD-074 FR-OFF-05, AD-075 rule 7).
    const subjectIds = await this.getSubjectPropertyIds(opportunityId, agencyId);
    const auditFilters = [
      `and(entity_type.eq.opportunity,entity_id.eq.${opportunityId})`,
      // Its viewings' and offers' rows (metadata.opportunity_id, idx_audit_deal_events).
      `and(entity_type.in.(viewing,offer),metadata->>opportunity_id.eq.${opportunityId})`,
      ...subjectIds.map((propertyId) => `and(entity_type.in.(offer,mandate),metadata->>property_id.eq.${propertyId})`),
    ];

    const { data: auditData, error: auditError } = await this.db
      .from('audit_log')
      .select('*')
      .eq('agency_id', agencyId)
      .or(auditFilters.join(','))
      .order('performed_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (auditError) throw new DomainError('errors.loadFailed', `Timeline audit fetch failed: ${auditError.message}`);

    const inquiries = await this.getDealInquiries(opportunityId, agencyId);

    // Batch-resolve all author UUIDs
    const profilesMap = await this.resolveAuthors(
      notesData ?? [],
      tasksData ?? [],
      auditData ?? []
    );

    // A seller deal's offer rows are on a buyer deal: name it, as the property timeline does.
    const enriched = this.enrichAudits(auditData ?? [], profilesMap);
    const audits = subjectIds.length > 0 ? await this.withDeals(enriched, agencyId, ['offer']) : enriched;

    return this.mergeAndSort(
      this.enrichNotes(notesData ?? [], profilesMap),
      this.enrichTasks(tasksData ?? [], profilesMap),
      audits,
      inquiries,
      limit,
      offset
    );
  }

  /**
   * A property's history (AD-057): its notes, its own audit rows, its listings' rows
   * (metadata.property_id), the link changes written on opportunities for it, and tasks with
   * this property.
   */
  async getPropertyTimeline(
    propertyId: string,
    agencyId: string,
    limit = 20,
    offset = 0
  ): Promise<TimelineEntry[]> {
    const { data: notesData, error: notesError } = await this.db
      .from('notes')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (notesError) throw new DomainError('errors.loadFailed', `Timeline notes fetch failed: ${notesError.message}`);

    const { data: tasksData, error: tasksError } = await this.db
      .from('tasks')
      .select(TASK_SELECT)
      .eq('agency_id', agencyId)
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (tasksError) throw new DomainError('errors.loadFailed', `Timeline tasks fetch failed: ${tasksError.message}`);

    const { data: auditData, error: auditError } = await this.db
      .from('audit_log')
      .select('*')
      .eq('agency_id', agencyId)
      // Only listing rows and link rows store metadata.property_id; idx_audit_property finds them.
      .or(`and(entity_type.eq.property,entity_id.eq.${propertyId}),metadata->>property_id.eq.${propertyId}`)
      .order('performed_at', { ascending: false })
      .range(0, offset + limit - 1);

    if (auditError) throw new DomainError('errors.loadFailed', `Timeline audit fetch failed: ${auditError.message}`);

    const profilesMap = await this.resolveAuthors(notesData ?? [], tasksData ?? [], auditData ?? []);
    const audits = await this.withDeals(this.enrichAudits(auditData ?? [], profilesMap), agencyId);

    return this.mergeAndSort(
      this.enrichNotes(notesData ?? [], profilesMap),
      this.enrichTasks(tasksData ?? [], profilesMap),
      audits,
      [],
      limit,
      offset
    );
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /** The subject property of a seller or landlord deal (none on a buyer or tenant deal). */
  private async getSubjectPropertyIds(opportunityId: string, agencyId: string): Promise<string[]> {
    const { data, error } = await this.db
      .from('opportunity_properties')
      .select('property_id')
      .eq('agency_id', agencyId)
      .eq('opportunity_id', opportunityId)
      .eq('relation', 'subject');

    if (error) throw new DomainError('errors.loadFailed', `Timeline subject fetch failed: ${error.message}`);
    return (data ?? []).map((row) => row.property_id as string);
  }

  /**
   * The inquiry the deal started from and the ones that joined it (AD-061). An inquiry is joined
   * when it isn't the deal's origin; its date on this timeline is when it joined.
   */
  private async getDealInquiries(opportunityId: string, agencyId: string): Promise<TimelineInquiry[]> {
    const { data: deal, error: dealError } = await this.db
      .from('opportunities')
      .select('inquiry_id')
      .eq('agency_id', agencyId)
      .eq('id', opportunityId)
      .maybeSingle();

    if (dealError) throw new DomainError('errors.loadFailed', `Timeline opportunity fetch failed: ${dealError.message}`);

    const originId = (deal?.inquiry_id as string | null | undefined) ?? null;
    const { data, error } = await this.db
      .from('inquiries')
      .select('*')
      .eq('agency_id', agencyId)
      .or(originId ? `opportunity_id.eq.${opportunityId},id.eq.${originId}` : `opportunity_id.eq.${opportunityId}`)
      .order('received_at', { ascending: false })
      .limit(DEAL_INQUIRY_CAP);

    if (error) throw new DomainError('errors.loadFailed', `Timeline inquiries fetch failed: ${error.message}`);

    return ((data ?? []) as TimelineInquiry[]).map((inquiry) => ({ ...inquiry, joined: inquiry.id !== originId }));
  }

  /** Adds the deal's title to the rows of `entityTypes` (by default every row that is on a deal). */
  private async withDeals(
    audits: TimelineAudit[],
    agencyId: string,
    entityTypes: readonly string[] = ['opportunity', 'viewing', 'offer'],
  ): Promise<TimelineAudit[]> {
    // A link row is written on its deal; a viewing or offer row names its deal in metadata (AD-073, AD-074).
    const dealOf = (a: TimelineAudit): string | null =>
      !entityTypes.includes(a.entity_type)
        ? null
        : a.entity_type === 'opportunity'
        ? a.entity_id
        : (a.entity_type === 'viewing' || a.entity_type === 'offer') && typeof a.metadata?.opportunity_id === 'string'
          ? a.metadata.opportunity_id
          : null;
    const ids = Array.from(new Set(audits.map(dealOf).filter((id): id is string => id !== null)));
    if (ids.length === 0) return audits;

    const { data, error } = await this.db
      .from('opportunities')
      .select('id, title')
      .eq('agency_id', agencyId)
      .in('id', ids);

    if (error) throw new DomainError('errors.loadFailed', `Timeline opportunities fetch failed: ${error.message}`);

    const titles = new Map((data ?? []).map((o) => [o.id as string, o.title as string]));
    return audits.map((a) => {
      const dealId = dealOf(a);
      if (dealId === null) return a;
      const title = titles.get(dealId);
      return { ...a, opportunity: title === undefined ? null : { id: dealId, title } };
    });
  }

  /**
   * Collects all unique non-null user UUIDs from all raw timeline rows,
   * then fetches the profiles in a single batched DB call.
   * Returns a Map<userId, Profile> for O(1) lookup.
   */
  private async resolveAuthors(
    notes: Array<Record<string, unknown>>,
    tasks: Array<Record<string, unknown>>,
    audits: Array<Record<string, unknown>>
  ): Promise<Map<string, Profile>> {
    const ids = new Set<string>();

    notes.forEach((n) => {
      if (n.created_by) ids.add(n.created_by as string);
    });
    tasks.forEach((t) => {
      if (t.created_by) ids.add(t.created_by as string);
      if (t.assigned_to) ids.add(t.assigned_to as string);
    });
    audits.forEach((a) => {
      if (a.performed_by) ids.add(a.performed_by as string);
    });

    if (ids.size === 0) return new Map();
    return this.profileRepo.getProfilesByIds(Array.from(ids));
  }

  private enrichNotes(
    notes: Array<Record<string, unknown>>,
    profilesMap: Map<string, Profile>
  ): TimelineNote[] {
    return notes.map((n) => {
      const createdBy = n.created_by as string | null;
      const profile = createdBy ? profilesMap.get(createdBy) : undefined;
      const author: AuthorInfo | null = profile
        ? profileToAuthor(profile)
        : createdBy
        ? fallbackAuthor(createdBy)
        : null;
      return { ...(n as unknown as TimelineNote), author };
    });
  }

  private enrichTasks(
    tasks: Array<Record<string, unknown>>,
    profilesMap: Map<string, Profile>
  ): TimelineTask[] {
    return tasks.filter((t) => !taskHiddenOnTimeline(t as { viewing?: null })).map((t) => {
      const createdBy = t.created_by as string | null;
      const profile = createdBy ? profilesMap.get(createdBy) : undefined;
      const author: AuthorInfo | null = profile
        ? profileToAuthor(profile)
        : createdBy
        ? fallbackAuthor(createdBy)
        : null;
      return { ...(t as unknown as TimelineTask), author };
    });
  }

  private enrichAudits(
    audits: Array<Record<string, unknown>>,
    profilesMap: Map<string, Profile>
  ): TimelineAudit[] {
    return audits.filter((a) => !hiddenOnTimeline(a as unknown as AuditLogEntry)).map((a) => {
      const performedBy = a.performed_by as string | null;
      const profile = performedBy ? profilesMap.get(performedBy) : undefined;
      const author: AuthorInfo | null = profile
        ? profileToAuthor(profile)
        : performedBy
        ? fallbackAuthor(performedBy)
        : null;
      return { ...(a as unknown as TimelineAudit), author };
    });
  }

  private mergeAndSort(
    notes: TimelineNote[],
    tasks: TimelineTask[],
    audits: TimelineAudit[],
    inquiries: TimelineInquiry[],
    limit: number,
    offset: number
  ): TimelineEntry[] {
    const entries: TimelineEntry[] = [];

    notes.forEach((n) => entries.push({ type: 'note', timestamp: n.created_at, data: n }));

    tasks.forEach((t) => {
      entries.push({ type: 'task', timestamp: t.created_at, data: t, isCompletionEvent: false });
      if (t.status === 'completed' && t.completed_at) {
        entries.push({ type: 'task', timestamp: t.completed_at, data: t, isCompletionEvent: true });
      }
    });

    audits.forEach((a) => entries.push({ type: 'audit', timestamp: a.performed_at, data: a }));
    inquiries.forEach((i) =>
      entries.push({ type: 'inquiry', timestamp: i.joined ? (i.joined_at ?? i.updated_at) : i.received_at, data: i })
    );

    // Sort by timestamp DESC
    entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    // Paginate
    return entries.slice(offset, offset + limit);
  }
}
