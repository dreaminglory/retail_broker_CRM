import { DomainError } from '@/lib/errors';
/**
 * Contact repository.
 * Handles contacts and their contact_methods as a unit.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Contact,
  ContactMethod,
  ContactListCounts,
  ContactListFilters,
  ContactListRow,
  ContactOption,
  ContactWithMethods,
  CreateContactInput,
  UpdateContactInput,
  AddContactMethodInput,
} from './types';
import { escapeLikePattern, generateDisplayName, normalizeContactMethodValue } from './validation';

export interface ContactListOptions extends Partial<Omit<ContactListFilters, 'status'>> {
  /** Filter by status. Defaults to 'active'. */
  status?: 'active' | 'archived' | 'all';
  limit?: number;
  offset?: number;
}

export class ContactRepository {
  constructor(private readonly db: SupabaseClient) {}

  // ── Contacts ─────────────────────────────────────────────────────────────

  async findAll(agencyId: string, opts: ContactListOptions = {}): Promise<ContactListRow[]> {
    const { rows } = await this.findPage(agencyId, opts);
    return rows;
  }

  /**
   * One page of rows plus the total that match the filters (for the pager). Reads
   * `contact_list_v` (spec app-polish): each row carries its roles, temperature and
   * responsible broker.
   */
  async findPage(
    agencyId: string,
    opts: ContactListOptions = {}
  ): Promise<{ rows: ContactListRow[]; total: number }> {
    const { status = 'active', search, role, temperature, responsible, limit = 50, offset = 0 } = opts;

    let query = this.db
      .from('contact_list_v')
      .select('*', { count: 'exact' })
      .eq('agency_id', agencyId)
      .order('display_name', { ascending: true })
      .order('id', { ascending: true }) // tie-break so pages never overlap
      .range(offset, offset + limit - 1);

    if (status !== 'all') {
      query = query.eq('status', status);
    }
    if (search) {
      query = query.ilike('display_name', `%${search}%`);
    }
    if (role) {
      query = query.contains('roles', [role]);
    }
    if (temperature) {
      query = query.eq('temperature', temperature);
    }
    if (responsible === 'none') {
      // In a role, and no open deal is owned by an active member (spec A2).
      query = query.neq('roles', '{}').eq('has_active_owner', false);
    } else if (responsible) {
      query = query.eq('responsible_id', responsible);
    }

    const { data, count, error } = await query;
    if (error?.code === 'PGRST103') {
      // Offset past the last row: ask for the count only, so loadPage can fall back to the last page.
      const retry = await query.range(0, 0);
      if (!retry.error) return { rows: [], total: retry.count ?? 0 };
    }
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch contacts: ${error.message}`);
    return { rows: (data ?? []) as ContactListRow[], total: count ?? 0 };
  }

  /** The tab counts over the active contacts of the caller's agency (RLS), in one call. */
  async listCounts(): Promise<ContactListCounts> {
    const { data, error } = await this.db.rpc('contact_list_counts').single();
    if (error) throw new DomainError('errors.loadFailed', `Failed to count contacts: ${error.message}`);
    const row = data as { all_count: number; buyer: number; owner: number; tenant: number; no_responsible: number };
    return { all: row.all_count, buyer: row.buyer, owner: row.owner, tenant: row.tenant, noResponsible: row.no_responsible };
  }

  /** Active contacts whose name matches `query`, for the async contact pickers. */
  async searchForPicker(agencyId: string, query: string, limit: number): Promise<ContactOption[]> {
    let request = this.db
      .from('contacts')
      .select('id, display_name, company_name, type')
      .eq('agency_id', agencyId)
      .eq('status', 'active')
      .order('display_name', { ascending: true })
      .order('id', { ascending: true })
      .limit(limit);

    if (query) {
      request = request.ilike('display_name', `%${escapeLikePattern(query)}%`);
    }

    const { data, error } = await request;
    if (error) throw new DomainError('errors.loadFailed', `Failed to search contacts: ${error.message}`);
    return (data ?? []) as ContactOption[];
  }

  /** Contacts by id (the ones an opportunity links to), scoped to the agency. */
  async findByIds(ids: string[], agencyId: string): Promise<Contact[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from('contacts')
      .select('*')
      .eq('agency_id', agencyId)
      .in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch contacts: ${error.message}`);
    return (data ?? []) as Contact[];
  }

  /** As `findByIds`, with each contact's methods (call links on a deal, spec phone-loop). */
  async findByIdsWithMethods(ids: string[], agencyId: string): Promise<ContactWithMethods[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from('contacts')
      .select('*, contact_methods(*)')
      .eq('agency_id', agencyId)
      .in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch contacts: ${error.message}`);
    return (data ?? []) as ContactWithMethods[];
  }

  async findById(id: string, agencyId: string): Promise<ContactWithMethods | null> {
    const { data, error } = await this.db
      .from('contacts')
      .select('*, contact_methods(*)')
      .eq('id', id)
      .eq('agency_id', agencyId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw new DomainError('errors.loadFailed', `Failed to fetch contact: ${error.message}`);
    }
    return data as ContactWithMethods;
  }

  async create(
    agencyId: string,
    userId: string,
    input: CreateContactInput
  ): Promise<ContactWithMethods> {
    const displayName = generateDisplayName(input.type, {
      first_name: input.first_name,
      last_name: input.last_name,
      company_name: input.company_name,
    });

    // Insert the contact row
    const { data: contact, error: contactError } = await this.db
      .from('contacts')
      .insert({
        agency_id: agencyId,
        type: input.type,
        first_name: input.first_name ?? null,
        last_name: input.last_name ?? null,
        company_name: input.company_name ?? null,
        display_name: displayName,
        notes: input.notes ?? null,
        created_by: userId,
      })
      .select()
      .single();

    if (contactError) throw new DomainError('errors.saveFailed', `Failed to create contact: ${contactError.message}`);

    // Insert contact methods if provided
    const methods: ContactMethod[] = [];
    if (input.contact_methods && input.contact_methods.length > 0) {
      const methodRows = input.contact_methods.map((m) => ({
        contact_id: (contact as Contact).id,
        agency_id: agencyId,
        type: m.type,
        value: normalizeContactMethodValue(m.type, m.value),
        label: m.label ?? null,
        is_primary: m.is_primary ?? false,
      }));

      const { data: inserted, error: methodError } = await this.db
        .from('contact_methods')
        .insert(methodRows)
        .select();

      if (methodError) throw new DomainError('errors.saveFailed', `Failed to save contact methods: ${methodError.message}`);
      methods.push(...((inserted ?? []) as ContactMethod[]));
    }

    return { ...(contact as Contact), contact_methods: methods };
  }

  async update(
    id: string,
    agencyId: string,
    input: UpdateContactInput
  ): Promise<ContactWithMethods> {
    // Fetch current record to recompute display_name if names changed
    const current = await this.findById(id, agencyId);
    if (!current) throw new DomainError('errors.not_found', 'Contact not found');

    const displayName = generateDisplayName(input.type ?? current.type, {
      first_name: input.first_name !== undefined ? input.first_name : current.first_name,
      last_name: input.last_name !== undefined ? input.last_name : current.last_name,
      company_name: input.company_name !== undefined ? input.company_name : current.company_name,
    });

    const { data, error } = await this.db
      .from('contacts')
      .update({
        ...(input.type !== undefined && { type: input.type }),
        ...(input.first_name !== undefined && { first_name: input.first_name }),
        ...(input.last_name !== undefined && { last_name: input.last_name }),
        ...(input.company_name !== undefined && { company_name: input.company_name }),
        ...(input.notes !== undefined && { notes: input.notes }),
        ...(input.status !== undefined && { status: input.status }),
        display_name: displayName,
      })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .select('*, contact_methods(*)')
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to update contact: ${error.message}`);
    return data as ContactWithMethods;
  }

  async archive(id: string, agencyId: string): Promise<Contact> {
    const { data, error } = await this.db
      .from('contacts')
      .update({ status: 'archived' })
      .eq('id', id)
      .eq('agency_id', agencyId)
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to archive contact: ${error.message}`);
    return data as Contact;
  }

  // ── Contact Methods ───────────────────────────────────────────────────────

  async addContactMethod(
    contactId: string,
    agencyId: string,
    input: AddContactMethodInput
  ): Promise<ContactMethod> {
    // If this method is being set as primary, clear other primaries first
    if (input.is_primary) {
      await this.db
        .from('contact_methods')
        .update({ is_primary: false })
        .eq('contact_id', contactId)
        .eq('agency_id', agencyId);
    }

    const { data, error } = await this.db
      .from('contact_methods')
      .insert({
        contact_id: contactId,
        agency_id: agencyId,
        type: input.type,
        value: normalizeContactMethodValue(input.type, input.value),
        label: input.label ?? null,
        is_primary: input.is_primary ?? false,
      })
      .select()
      .single();

    if (error) throw new DomainError('errors.saveFailed', `Failed to add contact method: ${error.message}`);
    return data as ContactMethod;
  }

  async removeContactMethod(id: string, agencyId: string): Promise<void> {
    const { error } = await this.db
      .from('contact_methods')
      .delete()
      .eq('id', id)
      .eq('agency_id', agencyId);

    if (error) throw new DomainError('errors.deleteFailed', `Failed to remove contact method: ${error.message}`);
  }

  async setPrimaryContactMethod(id: string, contactId: string, agencyId: string): Promise<void> {
    // Clear the other primaries, then set the chosen one. The chosen one is left alone, so
    // choosing the current primary changes nothing and writes no history (data-history rule 5).
    const { error: clearError } = await this.db
      .from('contact_methods')
      .update({ is_primary: false })
      .eq('contact_id', contactId)
      .eq('agency_id', agencyId)
      .neq('id', id);

    if (clearError) throw new DomainError('errors.saveFailed', `Failed to clear primary: ${clearError.message}`);

    const { error } = await this.db
      .from('contact_methods')
      .update({ is_primary: true })
      .eq('id', id)
      .eq('agency_id', agencyId);

    if (error) throw new DomainError('errors.saveFailed', `Failed to set primary contact method: ${error.message}`);
  }
}
