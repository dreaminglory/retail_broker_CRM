import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { ContactRole } from '@/domain/contacts/types';
import { recentKey } from './assemble';
import type { RecentEntityType, RecentItem, RecentView } from './types';

type Resolved = Map<string, Omit<RecentItem, 'viewedAt'>>;

/** The role the subline names when a contact has several: the order of the contacts tabs. */
const ROLE_ORDER: readonly ContactRole[] = ['buyer', 'owner', 'tenant'];

/**
 * `recent_views` and the titles of what they point to. Every read runs under the caller's RLS and
 * is filtered by agency in code too, so a record from another agency, a deleted one or a contact
 * that lost a merge never resolves (AD-077).
 */
export class RecentViewRepository {
  constructor(private readonly db: SupabaseClient) {}

  async listViews(userId: string, agencyId: string, limit: number): Promise<RecentView[]> {
    const { data, error } = await this.db
      .from('recent_views')
      .select('entity_type, entity_id, viewed_at')
      .eq('user_id', userId)
      .eq('agency_id', agencyId)
      .order('viewed_at', { ascending: false })
      .limit(limit);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load recent views: ${error.message}`);
    return (data ?? []) as RecentView[];
  }

  async record(type: RecentEntityType, id: string): Promise<void> {
    const { error } = await this.db.rpc('record_view', { p_entity_type: type, p_entity_id: id });
    if (error) throw new DomainError(error.message.startsWith('errors.') ? error.message : 'errors.saveFailed', `record_view failed: ${error.message}`);
  }

  /** One `IN` query per type present (at most four, plus the merge check for contacts). */
  async resolve(agencyId: string, views: readonly RecentView[]): Promise<Resolved> {
    const ids = (type: RecentEntityType) => views.filter((v) => v.entity_type === type).map((v) => v.entity_id);
    const resolved: Resolved = new Map();
    const [contacts, deals, properties, inquiries] = await Promise.all([
      this.contacts(agencyId, ids('contact')),
      this.deals(agencyId, ids('opportunity')),
      this.properties(agencyId, ids('property')),
      this.inquiries(agencyId, ids('inquiry')),
    ]);
    for (const item of [...contacts, ...deals, ...properties, ...inquiries]) resolved.set(recentKey(item.type, item.id), item);
    return resolved;
  }

  private async contacts(agencyId: string, ids: string[]): Promise<Omit<RecentItem, 'viewedAt'>[]> {
    if (ids.length === 0) return [];
    const [rows, merged] = await Promise.all([
      this.db.from('contact_list_v').select('id, display_name, roles').eq('agency_id', agencyId).in('id', ids),
      this.db.from('merge_history').select('loser_contact_id').eq('agency_id', agencyId).in('loser_contact_id', ids),
    ]);
    if (rows.error) throw new DomainError('errors.loadFailed', `Failed to load recent contacts: ${rows.error.message}`);
    if (merged.error) throw new DomainError('errors.loadFailed', `Failed to load merges: ${merged.error.message}`);
    const losers = new Set((merged.data ?? []).map((row) => row.loser_contact_id as string));
    return (rows.data ?? [])
      .filter((row) => !losers.has(row.id as string))
      .map((row) => {
        const roles = (row.roles ?? []) as ContactRole[];
        return {
          type: 'contact' as const,
          id: row.id as string,
          title: row.display_name as string,
          detail: { type: 'contact' as const, role: ROLE_ORDER.find((role) => roles.includes(role)) ?? null },
        };
      });
  }

  private async deals(agencyId: string, ids: string[]): Promise<Omit<RecentItem, 'viewedAt'>[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db.from('opportunities').select('id, title, type').eq('agency_id', agencyId).in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load recent deals: ${error.message}`);
    return (data ?? []).map((row) => ({
      type: 'opportunity' as const,
      id: row.id as string,
      title: row.title as string,
      detail: { type: 'opportunity' as const, dealType: row.type as string },
    }));
  }

  private async properties(agencyId: string, ids: string[]): Promise<Omit<RecentItem, 'viewedAt'>[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from('properties')
      .select('id, code, type, rooms, area_m2, address')
      .eq('agency_id', agencyId)
      .in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load recent properties: ${error.message}`);
    return (data ?? []).map((row) => ({
      type: 'property' as const,
      id: row.id as string,
      title: (row.address as string | null) || `#${row.code}`,
      detail: {
        type: 'property' as const,
        code: row.code as number,
        propertyType: row.type as string,
        rooms: (row.rooms as number | null) ?? null,
        areaM2: row.area_m2 === null ? null : Number(row.area_m2),
      },
    }));
  }

  private async inquiries(agencyId: string, ids: string[]): Promise<Omit<RecentItem, 'viewedAt'>[]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from('inquiries')
      .select('id, caller_name, caller_phone, caller_email, subject, contacts(display_name), lead_sources(name)')
      .eq('agency_id', agencyId)
      .in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load recent inquiries: ${error.message}`);
    return (data ?? []).map((row) => {
      const source = row.lead_sources as unknown as { name: string } | null;
      const contact = row.contacts as unknown as { display_name: string } | null;
      return {
        type: 'inquiry' as const,
        id: row.id as string,
        // Empty when the inquiry names nobody: the UI shows "Unknown caller".
        title:
          (row.caller_name as string | null) ||
          contact?.display_name ||
          (row.caller_phone as string | null) ||
          (row.caller_email as string | null) ||
          (row.subject as string | null) ||
          '',
        detail: { type: 'inquiry' as const, sourceName: source?.name ?? null },
      };
    });
  }
}
