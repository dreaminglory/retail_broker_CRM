import { DomainError, rpcFailure } from '@/lib/errors';
/**
 * Opportunity repository.
 * Handles opportunities, participants, and stage transitions.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Opportunity,
  OpportunityParticipant,
  OpportunityWithDetails,
  CreateOpportunityInput,
  UpdateOpportunityInput,
  CloseOpportunityInput,
  AddParticipantInput,
  Temperature,
  OpportunityListOptions,
} from './types';

/** Ids per agency-check query (findIdsInAgency). */
const ID_CHECK_CHUNK = 100;

/** Rows per page when every active deal's value is read (dealValues). */
const VALUE_PAGE = 1000;

export class OpportunityRepository {
  constructor(private readonly db: SupabaseClient) {}

  // ── Opportunities ─────────────────────────────────────────────────────────

  /**
   * The ids among these that are deals of the agency (a bulk change's agency check in code).
   * Checked 100 at a time: the ids travel in the query URL, and 200 of them would near the
   * 8 KB limit of common proxies.
   */
  async findIdsInAgency(ids: string[], agencyId: string): Promise<string[]> {
    const found: string[] = [];
    for (let start = 0; start < ids.length; start += ID_CHECK_CHUNK) {
      const { data, error } = await this.db
        .from('opportunities')
        .select('id')
        .eq('agency_id', agencyId)
        .in('id', ids.slice(start, start + ID_CHECK_CHUNK));
      if (error) throw new DomainError('errors.loadFailed', error.message);
      found.push(...(data ?? []).map((row: { id: string }) => row.id));
    }
    return found;
  }

  /** Temperature by deal id for those of these that are the agency's ("Най-важно сега" ties). */
  async findTemperatures(ids: string[], agencyId: string): Promise<Record<string, Temperature | null>> {
    const unique = [...new Set(ids)];
    const found: Record<string, Temperature | null> = {};
    for (let start = 0; start < unique.length; start += ID_CHECK_CHUNK) {
      const { data, error } = await this.db
        .from('opportunities')
        .select('id, temperature')
        .eq('agency_id', agencyId)
        .in('id', unique.slice(start, start + ID_CHECK_CHUNK));
      if (error) throw new DomainError('errors.loadFailed', error.message);
      for (const row of (data ?? []) as { id: string; temperature: Temperature | null }[]) found[row.id] = row.temperature;
    }
    return found;
  }

  async findById(id: string, agencyId: string): Promise<OpportunityWithDetails | null> {
    const { data, error } = await this.db
      .from('opportunities')
      .select('*, participants:opportunity_participants(*)')
      .eq('id', id)
      .eq('agency_id', agencyId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw new DomainError('errors.loadFailed', `Failed to fetch opportunity: ${error.message}`);
    }
    return data as OpportunityWithDetails;
  }

  async findByContactId(contactId: string, agencyId: string): Promise<Opportunity[]> {
    const [primaryRes, participantRes] = await Promise.all([
      this.db
        .from('opportunities')
        .select('*')
        .eq('primary_contact_id', contactId)
        .eq('agency_id', agencyId)
        .order('updated_at', { ascending: false }),
      this.db
        .from('opportunity_participants')
        .select('opportunity_id, opportunities(*)')
        .eq('contact_id', contactId)
        .eq('agency_id', agencyId)
    ]);

    if (primaryRes.error) throw new DomainError('errors.loadFailed', `Failed to fetch primary opportunities: ${primaryRes.error.message}`);
    if (participantRes.error) throw new DomainError('errors.loadFailed', `Failed to fetch participant opportunities: ${participantRes.error.message}`);

    const oppsMap = new Map<string, Opportunity>();
    
    // Add primary opportunities first
    for (const opp of (primaryRes.data as Opportunity[])) {
      oppsMap.set(opp.id, opp);
    }
    
    // Add opportunities where contact is a participant
    for (const row of participantRes.data) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const opp = row.opportunities as any;
      if (opp && !Array.isArray(opp) && !oppsMap.has(opp.id)) {
        oppsMap.set(opp.id, opp as Opportunity);
      }
    }
    
    // Convert to array and sort: active first, then by updated_at desc
    const allOpps = Array.from(oppsMap.values());
    allOpps.sort((a, b) => {
      // Sort by status (active first)
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (a.status !== 'active' && b.status === 'active') return 1;
      
      // Then by updated_at desc
      const dateA = new Date(a.updated_at).getTime();
      const dateB = new Date(b.updated_at).getTime();
      return dateB - dateA;
    });

    return allOpps;
  }

  async create(
    agencyId: string,
    userId: string,
    input: CreateOpportunityInput
  ): Promise<Opportunity> {
    const { data, error } = await this.db
      .from('opportunities')
      .insert({
        agency_id: agencyId,
        title: input.title,
        type: input.type,
        stage_id: input.stage_id,
        source_id: input.source_id ?? null,
        inquiry_id: input.inquiry_id ?? null,
        primary_contact_id: input.primary_contact_id ?? null,
        assigned_to: input.assigned_to ?? null,
        temperature: input.temperature ?? 'warm',
        expected_value: input.expected_value ?? null,
        currency: input.currency ?? 'EUR',
        notes: input.notes ?? null,
        created_by: userId,
      })
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to create opportunity: ${error.message}`);
    return data as Opportunity;
  }

  async update(
    id: string,
    agencyId: string,
    input: UpdateOpportunityInput
  ): Promise<Opportunity> {
    const { data, error } = await this.db
      .from('opportunities')
      .update({
        ...(input.title !== undefined && { title: input.title }),
        ...(input.type !== undefined && { type: input.type }),
        ...(input.stage_id !== undefined && { stage_id: input.stage_id }),
        ...(input.source_id !== undefined && { source_id: input.source_id }),
        ...(input.primary_contact_id !== undefined && { primary_contact_id: input.primary_contact_id }),
        ...(input.assigned_to !== undefined && { assigned_to: input.assigned_to }),
        ...(input.temperature !== undefined && { temperature: input.temperature }),
        ...(input.expected_value !== undefined && { expected_value: input.expected_value }),
        ...(input.currency !== undefined && { currency: input.currency }),
        ...(input.notes !== undefined && { notes: input.notes }),
      })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .select()
      .single();

    if (error) {
      // A type change its property links (rule 5) or its requirement (requirements rule 1)
      // don't allow: the trigger keys.
      if (
        error.code === 'P0001' &&
        (error.message === 'opportunities.errors.typeHasProperties' || error.message === 'opportunities.errors.typeHasRequirement')
      ) {
        throw new DomainError(error.message);
      }
      throw new DomainError('errors.saveFailed', `Failed to update opportunity: ${error.message}`);
    }
    return data as Opportunity;
  }

  /** Reactivates a closed opportunity: sets status → 'active', clears closed_at and lost_reason. */
  async reactivate(id: string, agencyId: string): Promise<Opportunity> {
    const { data, error } = await this.db
      .from('opportunities')
      .update({ status: 'active', closed_at: null, lost_reason: null })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to reactivate opportunity: ${error.message}`);
    return data as Opportunity;
  }

  /**
   * Moves a deal to a stage through move_opportunity_stage (AD-084): an open stage changes the
   * stage; a terminal stage needs `close` and sets stage, status, closed_at and lost_reason
   * together. The RPC's `errors.board.*` keys come back as DomainErrors.
   */
  async moveStage(
    id: string,
    agencyId: string,
    stageId: string,
    close: CloseOpportunityInput | null
  ): Promise<Opportunity> {
    const { data, error } = await this.db.rpc('move_opportunity_stage', {
      p_opportunity_id: id,
      p_stage_id: stageId,
      p_close: close,
    });
    if (error) throw rpcFailure(error);
    const row = data as Opportunity;
    if (row.agency_id !== agencyId) {
      throw new DomainError('errors.loadFailed', 'move_opportunity_stage returned a deal of another agency');
    }
    return row;
  }

  // ── Board (manager-insight, FR-OPP-18) ────────────────────────────────────

  /**
   * AD-085 deal values by deal id (`deal_value(opportunities)`, read as a computed column). A few
   * ids are asked for by id; many are read as the agency's whole active set, in pages of 1000.
   */
  async dealValues(agencyId: string, ids: string[]): Promise<Map<string, number | null>> {
    const values = new Map<string, number | null>();
    if (ids.length === 0) return values;
    const take = (rows: { id: string; deal_value: number | string | null }[] | null) => {
      for (const row of rows ?? []) values.set(row.id, row.deal_value === null ? null : Number(row.deal_value));
    };
    if (ids.length <= ID_CHECK_CHUNK) {
      const { data, error } = await this.db
        .from('opportunities')
        .select('id, deal_value')
        .eq('agency_id', agencyId)
        .in('id', ids);
      if (error) throw new DomainError('errors.loadFailed', `Failed to fetch deal values: ${error.message}`);
      take(data as never);
      return values;
    }
    for (let from = 0; ; from += VALUE_PAGE) {
      const { data, error } = await this.db
        .from('opportunities')
        .select('id, deal_value')
        .eq('agency_id', agencyId)
        .eq('status', 'active')
        .order('id')
        .range(from, from + VALUE_PAGE - 1);
      if (error) throw new DomainError('errors.loadFailed', `Failed to fetch deal values: ${error.message}`);
      take(data as never);
      if ((data ?? []).length < VALUE_PAGE) break;
    }
    return values;
  }

  /** Primary contacts' display names by contact id. */
  async contactNames(agencyId: string, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    const names = new Map<string, string>();
    for (let start = 0; start < unique.length; start += ID_CHECK_CHUNK) {
      const { data, error } = await this.db
        .from('contacts')
        .select('id, display_name')
        .eq('agency_id', agencyId)
        .in('id', unique.slice(start, start + ID_CHECK_CHUNK));
      if (error) throw new DomainError('errors.loadFailed', `Failed to fetch contacts: ${error.message}`);
      for (const row of (data ?? []) as { id: string; display_name: string }[]) names.set(row.id, row.display_name);
    }
    return names;
  }

  /**
   * The deals sitting in a terminal stage that were closed since `since` (newest first), or that
   * are still `active` there (the stage select can put a deal in one without closing it), with
   * the count. Only the simple list filters apply (owner, type, temperature, source, title).
   */
  async terminalStageDeals(
    agencyId: string,
    stageId: string,
    since: string,
    filters: Pick<OpportunityListOptions, 'assignedTo' | 'type' | 'temperature' | 'sourceId' | 'search'>,
    limit: number
  ): Promise<{ rows: (Opportunity & { deal_value: number | string | null })[]; total: number }> {
    let query = this.db
      .from('opportunities')
      .select('*, deal_value', { count: 'exact' })
      .eq('agency_id', agencyId)
      .eq('stage_id', stageId)
      .or(`closed_at.gte.${since},status.eq.active`);
    if (filters.assignedTo) query = query.eq('assigned_to', filters.assignedTo);
    if (filters.type && filters.type !== 'all') query = query.eq('type', filters.type);
    if (filters.temperature) query = query.eq('temperature', filters.temperature);
    if (filters.sourceId) query = query.eq('source_id', filters.sourceId);
    const search = filters.search?.trim().replace(/[%_,()]/g, ' ');
    if (search) query = query.ilike('title', `%${search}%`);
    const { data, error, count } = await query
      .order('closed_at', { ascending: false, nullsFirst: false })
      .order('id')
      .limit(limit);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch closed deals: ${error.message}`);
    return { rows: (data ?? []) as never, total: count ?? 0 };
  }

  // ── Participants ──────────────────────────────────────────────────────────

  async addParticipant(
    opportunityId: string,
    agencyId: string,
    input: AddParticipantInput
  ): Promise<OpportunityParticipant> {
    const { data, error } = await this.db
      .from('opportunity_participants')
      .insert({
        opportunity_id: opportunityId,
        agency_id: agencyId,
        contact_id: input.contact_id ?? null,
        user_id: input.user_id ?? null,
        role: input.role,
        notes: input.notes ?? null,
      })
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to add participant: ${error.message}`);
    return data as OpportunityParticipant;
  }

  async removeParticipant(id: string, agencyId: string): Promise<void> {
    const { error } = await this.db
      .from('opportunity_participants')
      .delete()
      .eq('id', id)
      .eq('agency_id', agencyId);

    if (error) throw new DomainError('errors.deleteFailed', `Failed to remove participant: ${error.message}`);
  }
}
