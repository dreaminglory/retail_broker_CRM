import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { OPEN_LISTING_STATUSES } from '@/domain/listings/validation';
import { escapeLikePattern } from '@/domain/contacts/validation';
import { DEFAULT_AGENCY_TIMEZONE, getStaleThreshold } from '@/lib/time/agency-day';
import { hasListingFilter, widensActiveTab, type PropertyListFilters } from './list-filters';
import type { Property, PropertyListCounts, PropertyWithOpenListings } from './types';
import type { PropertyFormValues } from './validation';

/**
 * A failed property write as a DomainError: the i18n keys the property triggers raise (AD-032),
 * the area-in-settlement foreign key (L4), else `errors.saveFailed`.
 */
export function propertyWriteFailure(error: { code?: string; message: string }): DomainError {
  if (error.code === 'P0001' && /^[a-z]+\.errors\.\w+$/.test(error.message)) return new DomainError(error.message);
  if (error.code === '23503' && error.message.includes('fk_properties_area')) {
    return new DomainError('properties.errors.areaNotInSettlement');
  }
  return new DomainError('errors.saveFailed', `Failed to save property: ${error.message}`);
}

export class PropertyRepository {
  constructor(private readonly db: SupabaseClient) {}

  async findById(id: string, agencyId: string): Promise<Property | null> {
    const { data, error } = await this.db
      .from('properties')
      .select('*')
      .eq('id', id)
      .eq('agency_id', agencyId)
      .maybeSingle();

    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch property: ${error.message}`);
    return data as Property | null;
  }

  /**
   * Active properties for a picker (rule 8), newest first: "#1042" or "1042" matches the code,
   * anything else the address.
   */
  async searchActive(agencyId: string, query: string, limit: number): Promise<Property[]> {
    let request = this.db
      .from('properties')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('status', 'active')
      .order('code', { ascending: false })
      .limit(limit);

    const code = /^#?(\d{1,9})$/.exec(query)?.[1];
    if (code) request = request.eq('code', Number(code));
    else if (query) request = request.ilike('address', `%${escapeLikePattern(query)}%`);

    const { data, error } = await request;
    if (error) throw new DomainError('errors.loadFailed', `Failed to search properties: ${error.message}`);
    return (data ?? []) as Property[];
  }

  /**
   * One page of a tab of `property_list_v`, newest first, with each property's open listings.
   * A listing filter joins a second, `!inner` copy of listings, so a property shows once however many of its
   * listings match, and one without a match drops out.
   */
  async findPage(
    agencyId: string,
    filters: PropertyListFilters,
    { limit, offset, timezone = DEFAULT_AGENCY_TIMEZONE }: { limit: number; offset: number; timezone?: string },
  ): Promise<{ rows: PropertyWithOpenListings[]; total: number }> {
    const listingFilter = hasListingFilter(filters);
    const select = [
      '*',
      'open_listings:listings!fk_listings_property(id, offer_type, price, status)',
      // The current owners, by name, for the grid card (FR-PRP-15).
      'owners:property_parties!fk_property_parties_property(contact:contacts!fk_property_parties_contact(display_name))',
      ...(listingFilter ? ['matching:listings!fk_listings_property!inner(id)'] : []),
    ].join(', ');

    let query = this.db
      .from('property_list_v')
      .select(select, { count: 'exact' })
      .eq('agency_id', agencyId)
      .in('open_listings.status', OPEN_LISTING_STATUSES)
      .eq('owners.role', 'owner')
      .is('owners.ended_at', null);

    query = widensActiveTab(filters) ? query.eq('status', 'active') : query.eq('tab', filters.status);
    if (filters.type) query = query.eq('type', filters.type);
    if (filters.settlementId) query = query.eq('settlement_id', filters.settlementId);
    if (filters.areaId) query = query.eq('area_id', filters.areaId);
    if (filters.rooms) query = query.eq('rooms', filters.rooms);
    if (filters.assignedTo) query = query.eq('assigned_to', filters.assignedTo);
    if (filters.unowned) {
      // No responsible broker, or one who is no longer an active member (Табло health).
      const active = await this.activeMemberIds(agencyId);
      query = query.or(`assigned_to.is.null,assigned_to.not.in.(${active.join(',')})`);
    }

    if (listingFilter) {
      // Price and offer type match open listings unless a listing status is chosen.
      query = query.in('matching.status', filters.listingStatus ? [filters.listingStatus] : OPEN_LISTING_STATUSES);
      if (filters.offerType) query = query.eq('matching.offer_type', filters.offerType);
      if (filters.priceMin !== undefined) query = query.gte('matching.price', filters.priceMin);
      if (filters.priceMax !== undefined) query = query.lte('matching.price', filters.priceMax);
      if (filters.marketDays !== undefined) {
        // Listed on or before agency today minus the days = before the start of the day after that.
        query = query
          .eq('matching.status', 'active')
          .lt('matching.listed_at', getStaleThreshold(timezone, filters.marketDays - 1));
      }
    }

    const { data, error, count } = await query
      .order('code', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch properties: ${error.message}`);
    // The `matching` copy only filters; it isn't sent on to the page.
    type Raw = Omit<PropertyWithOpenListings, 'owner_names'> & {
      matching?: unknown;
      owners?: { contact: { display_name: string } | null }[];
    };
    const rows = ((data ?? []) as unknown as Raw[]).map((raw) => {
      const { owners, ...row } = raw;
      delete row.matching;
      return {
        ...row,
        owner_names: (owners ?? []).flatMap((owner) => (owner.contact ? [owner.contact.display_name] : [])),
      };
    });
    return { rows, total: count ?? 0 };
  }

  private async activeMemberIds(agencyId: string): Promise<string[]> {
    const { data, error } = await this.db
      .from('agency_memberships')
      .select('user_id')
      .eq('agency_id', agencyId)
      .eq('status', 'active');
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch members: ${error.message}`);
    return (data ?? []).map((row) => row.user_id as string);
  }

  /** The tab counts over the caller's agency (RLS), in one call. */
  async listCounts(): Promise<PropertyListCounts> {
    const { data, error } = await this.db.rpc('property_list_counts').single();
    if (error) throw new DomainError('errors.loadFailed', `Failed to count properties: ${error.message}`);
    const row = data as { active: number; reserved: number; closed: number; archived: number; dropped_this_week: number };
    return {
      active: row.active,
      reserved: row.reserved,
      closed: row.closed,
      archived: row.archived,
      droppedThisWeek: row.dropped_this_week,
    };
  }

  async update(id: string, agencyId: string, changes: Partial<Property>): Promise<Property> {
    const { data, error } = await this.db
      .from('properties')
      .update(changes)
      .eq('id', id)
      .eq('agency_id', agencyId)
      .select()
      .maybeSingle();

    if (error) throw propertyWriteFailure(error);
    if (!data) throw new DomainError('errors.not_found');
    return data as Property;
  }

  /** What keeps a property from being deleted (rule 1): links, open listings and tasks. */
  async countUsage(id: string, agencyId: string): Promise<number> {
    const count = async (table: string, open?: boolean) => {
      let query = this.db.from(table).select('id', { count: 'exact', head: true }).eq('agency_id', agencyId).eq('property_id', id);
      if (open) query = query.in('status', OPEN_LISTING_STATUSES);
      const { count: rows, error } = await query;
      if (error) throw new DomainError('errors.loadFailed', `Failed to count ${table}: ${error.message}`);
      return rows ?? 0;
    };
    const counts = await Promise.all([count('opportunity_properties'), count('listings', true), count('tasks')]);
    return counts.reduce((sum, rows) => sum + rows, 0);
  }

  /** False when RLS let nothing through: only owners and managers delete (T2). */
  async delete(id: string, agencyId: string): Promise<boolean> {
    const { data, error } = await this.db.from('properties').delete().eq('id', id).eq('agency_id', agencyId).select('id');

    if (error) {
      // A link added since the check: the foreign key is RESTRICT (L8).
      if (error.code === '23503') throw new DomainError('properties.errors.inUse');
      throw new DomainError('errors.deleteFailed', `Failed to delete property: ${error.message}`);
    }
    return (data ?? []).length > 0;
  }

  async create(
    agencyId: string,
    userId: string,
    input: PropertyFormValues & { assigned_to: string },
  ): Promise<Property> {
    const { data, error } = await this.db
      .from('properties')
      .insert({ ...input, agency_id: agencyId, created_by: userId })
      .select()
      .single();

    if (error) throw propertyWriteFailure(error);
    return data as Property;
  }
}
