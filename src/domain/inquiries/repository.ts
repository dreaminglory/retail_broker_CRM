/**
 * Inquiry repository.
 * Inquiries are immutable inbound events — status advances forward only (FR-INQ-04).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Inquiry, CreateInquiryInput, UpdateInquiryInput, JoinableOpportunity } from './types';
import { ProfileRepository } from '../profiles/repository';
import { DomainError } from '@/lib/errors';
import type { AuditLogEntry } from '@/domain/audit/types';
import { inquiryCallSummary, type InquiryCallRow } from './call-summary';
import type { DeskKpiRow } from './desk-kpis';

/** The inquiry's call tasks, for the card's last call and retry (spec phone-loop rule 9). */
const CALLS_EMBED = 'call_rows:tasks!fk_tasks_inquiry(status, task_type, outcome, completed_at, due_at, channel)';

/** Most deals the join step lists; a contact with more open deals is beyond a normal book. */
const JOINABLE_LIMIT = 50;

/** The desk figures read at most DESK_ROW_PAGES pages of DESK_ROW_PAGE rows (the API caps one page). */
const DESK_ROW_PAGE = 1000;
const DESK_ROW_PAGES = 20;

/** Most history rows the panel reads for one inquiry. */
const HISTORY_LIMIT = 100;

type JoinableRow = Omit<JoinableOpportunity, 'stage_name' | 'owner_name'> & {
  updated_at: string;
  stages: { name: string } | { name: string }[] | null;
};

/** A deal the caller's matches come from, with its requirement's budget. */
export type CallerDealRow = {
  id: string;
  title: string;
  type: 'buyer' | 'tenant';
  created_at: string;
  budget_min: number | null;
  budget_max: number | null;
};

type Budget = { budget_min: number | string | null; budget_max: number | string | null };
type CallerDealQueryRow = Omit<CallerDealRow, 'budget_min' | 'budget_max'> & { requirements: Budget | Budget[] | null };

function toCallerDeals(rows: unknown[]): CallerDealRow[] {
  const num = (value: number | string | null) => (value == null ? null : Number(value));
  return (rows as CallerDealQueryRow[]).flatMap(({ requirements, ...deal }) => {
    const requirement = Array.isArray(requirements) ? requirements[0] : requirements;
    if (!requirement) return [];
    return [{ ...deal, budget_min: num(requirement.budget_min), budget_max: num(requirement.budget_max) }];
  });
}

export interface InquiryListOptions {
  status?: 'new' | 'contacted' | 'converted' | 'dismissed' | 'all';
  assignedTo?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export class InquiryRepository {
  constructor(private readonly db: SupabaseClient) {}

  /**
   * The rows the desk figures read (AD-069): the agency's non-imported inquiries received since
   * `since`, plus any older one still `new`. Read in pages, as the API caps one response.
   */
  async findDeskKpiRows(agencyId: string, since: string): Promise<DeskKpiRow[]> {
    const rows: DeskKpiRow[] = [];
    for (let page = 0; page < DESK_ROW_PAGES; page++) {
      const { data, error } = await this.db
        .from('inquiries')
        .select('id, status, received_at, contacted_at, caller_name, caller_phone, source_id')
        .eq('agency_id', agencyId)
        .is('import_job_id', null)
        .or(`received_at.gte.${since},status.eq.new`)
        .order('received_at', { ascending: false })
        .order('id')
        .range(page * DESK_ROW_PAGE, (page + 1) * DESK_ROW_PAGE - 1);
      if (error) throw new DomainError('errors.loadFailed', `Failed to load the desk figures: ${error.message}`);
      rows.push(...((data ?? []) as DeskKpiRow[]));
      if ((data ?? []).length < DESK_ROW_PAGE) break;
    }
    return rows;
  }

  /**
   * Open (`active`/`nurture`) buyer and tenant deals that have a requirement, newest first: the
   * contact's (as primary contact or participant) or the one given deal. Feeds the inquiry
   * panel's matches (FR-INQ-20, plan answer 2).
   */
  async findCallerDeals(
    agencyId: string,
    by: { contactId: string } | { opportunityId: string },
    limit: number,
  ): Promise<CallerDealRow[]> {
    const columns = 'id, title, type, created_at, requirements!inner(budget_min, budget_max)';
    const deals = () =>
      this.db
        .from('opportunities')
        .select(columns)
        .eq('agency_id', agencyId)
        .in('status', ['active', 'nurture'])
        .in('type', ['buyer', 'tenant']);

    if ('opportunityId' in by) {
      const { data, error } = await deals().eq('id', by.opportunityId);
      if (error) throw new DomainError('errors.loadFailed', `Failed to load the caller's deal: ${error.message}`);
      return toCallerDeals(data ?? []);
    }

    const [primary, participating] = await Promise.all([
      deals()
        .eq('primary_contact_id', by.contactId)
        .order('created_at', { ascending: false })
        .limit(limit),
      this.db
        .from('opportunity_participants')
        .select(`opportunities!inner(${columns})`)
        .eq('agency_id', agencyId)
        .eq('contact_id', by.contactId)
        .in('opportunities.status', ['active', 'nurture'])
        .in('opportunities.type', ['buyer', 'tenant'])
        .limit(JOINABLE_LIMIT),
    ]);
    if (primary.error) throw new DomainError('errors.loadFailed', `Failed to load the caller's deals: ${primary.error.message}`);
    if (participating.error) {
      throw new DomainError('errors.loadFailed', `Failed to load the caller's participations: ${participating.error.message}`);
    }

    const byId = new Map<string, CallerDealRow>();
    for (const row of toCallerDeals(primary.data ?? [])) byId.set(row.id, row);
    const linked = (participating.data ?? []).flatMap((link) => {
      const deal = (link as { opportunities: unknown }).opportunities;
      return Array.isArray(deal) ? deal : deal ? [deal] : [];
    });
    for (const row of toCallerDeals(linked)) byId.set(row.id, row);
    return [...byId.values()]
      .sort((x, y) => y.created_at.localeCompare(x.created_at) || y.id.localeCompare(x.id))
      .slice(0, limit);
  }

  /**
   * The contact's open deals (active or nurture), as primary contact or participant, newest
   * first, at most JOINABLE_LIMIT. It only shapes the list: join_inquiry re-checks every rule
   * (AD-061).
   */
  async findJoinableOpportunities(agencyId: string, contactId: string): Promise<JoinableOpportunity[]> {
    const columns = 'id, title, type, status, assigned_to, next_action_at, updated_at, stages(name)';

    const [primary, participating] = await Promise.all([
      this.db
        .from('opportunities')
        .select(columns)
        .eq('agency_id', agencyId)
        .eq('primary_contact_id', contactId)
        .in('status', ['active', 'nurture'])
        .order('updated_at', { ascending: false })
        .limit(JOINABLE_LIMIT),
      this.db
        .from('opportunity_participants')
        .select(`opportunities!inner(${columns})`)
        .eq('agency_id', agencyId)
        .eq('contact_id', contactId)
        .in('opportunities.status', ['active', 'nurture'])
        .limit(JOINABLE_LIMIT),
    ]);
    if (primary.error) {
      throw new DomainError('errors.loadFailed', `Failed to load joinable deals: ${primary.error.message}`);
    }
    if (participating.error) {
      throw new DomainError('errors.loadFailed', `Failed to load participations: ${participating.error.message}`);
    }

    const byId = new Map<string, JoinableRow>();
    for (const row of (primary.data ?? []) as unknown as JoinableRow[]) byId.set(row.id, row);
    for (const link of (participating.data ?? []) as unknown as { opportunities: JoinableRow | JoinableRow[] | null }[]) {
      const deal = Array.isArray(link.opportunities) ? link.opportunities[0] : link.opportunities;
      if (deal) byId.set(deal.id, deal);
    }
    const rows = [...byId.values()]
      .sort((x, y) => y.updated_at.localeCompare(x.updated_at) || y.id.localeCompare(x.id))
      .slice(0, JOINABLE_LIMIT);

    const owners = await new ProfileRepository(this.db).getProfilesByIds(
      rows.map((r) => r.assigned_to).filter((id): id is string => !!id)
    );
    return rows.map((r) => {
      const stage = Array.isArray(r.stages) ? r.stages[0] : r.stages;
      return {
        id: r.id,
        title: r.title,
        type: r.type,
        status: r.status,
        stage_name: stage?.name ?? '',
        assigned_to: r.assigned_to,
        owner_name: r.assigned_to ? owners.get(r.assigned_to)?.display_name ?? null : null,
        next_action_at: r.next_action_at,
      };
    });
  }

  async findAll(agencyId: string, opts: InquiryListOptions = {}): Promise<Inquiry[]> {
    const { rows } = await this.findPage(agencyId, opts);
    return rows;
  }

  /** One page of rows plus the total that match the filters (for the pager). */
  async findPage(
    agencyId: string,
    opts: InquiryListOptions = {}
  ): Promise<{ rows: Inquiry[]; total: number }> {
    const { status = 'all', assignedTo, search, limit = 50, offset = 0 } = opts;

    let query = this.db
      .from('inquiries')
      .select(`*, ${CALLS_EMBED}`, { count: 'exact' })
      .eq('agency_id', agencyId)
      .order('received_at', { ascending: false })
      .order('id', { ascending: false }) // tie-break so pages never overlap
      .range(offset, offset + limit - 1);

    if (status !== 'all') {
      query = query.eq('status', status);
    }
    if (assignedTo) {
      query = query.eq('assigned_to', assignedTo);
    }
    if (search) {
      // Search across caller name, phone, email, and subject
      query = query.or(
        `caller_name.ilike.%${search}%,caller_phone.ilike.%${search}%,caller_email.ilike.%${search}%,subject.ilike.%${search}%`
      );
    }

    const { data, count, error } = await query;
    if (error?.code === 'PGRST103') {
      // Offset past the last row: ask for the count only, so loadPage can fall back to the last page.
      const retry = await query.range(0, 0);
      if (!retry.error) return { rows: [], total: retry.count ?? 0 };
    }
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch inquiries: ${error.message}`);
    const rows = ((data ?? []) as Array<Inquiry & { call_rows?: InquiryCallRow[] }>).map(({ call_rows, ...row }) => ({
      ...row,
      calls: inquiryCallSummary(call_rows),
    }));
    return { rows, total: count ?? 0 };
  }

  async findById(id: string, agencyId: string): Promise<Inquiry | null> {
    const { data, error } = await this.db
      .from('inquiries')
      .select('*')
      .eq('id', id)
      .eq('agency_id', agencyId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw new DomainError('errors.loadFailed', `Failed to fetch inquiry: ${error.message}`);
    }
    return data as Inquiry;
  }

  /** The inquiry's audit rows, newest first (FR-AUD-07). A handful per inquiry; the cap is a safety net. */
  async findHistory(id: string, agencyId: string): Promise<AuditLogEntry[]> {
    const { data, error } = await this.db
      .from('audit_log')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('entity_type', 'inquiry')
      .eq('entity_id', id)
      .order('performed_at', { ascending: false })
      .limit(HISTORY_LIMIT);

    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch inquiry history: ${error.message}`);
    return (data ?? []) as AuditLogEntry[];
  }

  async create(agencyId: string, userId: string, input: CreateInquiryInput): Promise<Inquiry> {
    const { data, error } = await this.db
      .from('inquiries')
      .insert({
        agency_id: agencyId,
        source_id: input.source_id ?? null,
        source_description: input.source_description ?? null,
        caller_name: input.caller_name ?? null,
        caller_phone: input.caller_phone ?? null,
        caller_email: input.caller_email ?? null,
        subject: input.subject ?? null,
        description: input.description ?? null,
        external_ref: input.external_ref ?? null,
        assigned_to: input.assigned_to ?? null,
        raw_payload: input.raw_payload ?? {},
        status: 'new',
        created_by: userId,
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new DomainError('errors.inquiries.external_ref_exists', 'External reference already exists');
      }
      throw new DomainError('errors.saveFailed', `Failed to create inquiry: ${error.message}`);
    }
    return data as Inquiry;
  }

  async update(id: string, agencyId: string, input: UpdateInquiryInput): Promise<Inquiry> {
    const { data, error } = await this.db
      .from('inquiries')
      .update({
        ...(input.source_id !== undefined && { source_id: input.source_id }),
        ...(input.source_description !== undefined && { source_description: input.source_description }),
        ...(input.contact_id !== undefined && { contact_id: input.contact_id }),
        ...(input.opportunity_id !== undefined && { opportunity_id: input.opportunity_id }),
        ...(input.assigned_to !== undefined && { assigned_to: input.assigned_to }),
        ...(input.status !== undefined && { status: input.status }),
        ...(input.dismissed_reason !== undefined && { dismissed_reason: input.dismissed_reason }),
        ...(input.caller_name !== undefined && { caller_name: input.caller_name }),
        ...(input.caller_phone !== undefined && { caller_phone: input.caller_phone }),
        ...(input.caller_email !== undefined && { caller_email: input.caller_email }),
        ...(input.subject !== undefined && { subject: input.subject }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.external_ref !== undefined && { external_ref: input.external_ref }),
      })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new DomainError('errors.inquiries.external_ref_exists', 'External reference already exists');
      }
      throw new DomainError('errors.saveFailed', `Failed to update inquiry: ${error.message}`);
    }
    return data as Inquiry;
  }
}
