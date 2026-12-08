import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { BellGroupSpan, NotificationEntityType, NotificationRow, NotificationTarget } from './types';

type Targets = Map<string, NotificationTarget>;

/** `notifications` rows and what they point at. Every read runs under the caller's RLS and is filtered by agency in code too. */
export class NotificationRepository {
  constructor(private readonly db: SupabaseClient) {}

  async unreadCount(userId: string, agencyId: string): Promise<number> {
    const { count, error } = await this.db
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('agency_id', agencyId)
      .is('read_at', null);
    if (error) throw new DomainError('errors.loadFailed', `Failed to count notifications: ${error.message}`);
    return count ?? 0;
  }

  async listRows(userId: string, agencyId: string, limit: number): Promise<NotificationRow[]> {
    const { data, error } = await this.db
      .from('notifications')
      .select('id, kind, entity_type, entity_id, actor_id, created_at, read_at')
      .eq('user_id', userId)
      .eq('agency_id', agencyId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load notifications: ${error.message}`);
    return (data ?? []) as NotificationRow[];
  }

  /** Sets `read_at` on the caller's unread rows among `ids` (all of them when `ids` is null). */
  async markRead(userId: string, agencyId: string, ids: string[] | null): Promise<void> {
    let query = this.db
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('agency_id', agencyId)
      .is('read_at', null);
    if (ids) query = query.in('id', ids);
    const { error } = await query;
    if (error) throw new DomainError('errors.saveFailed', `Failed to mark notifications read: ${error.message}`);
  }

  /** Every row of a grouped line's span, read or not (the line's count). */
  async countSpan(userId: string, agencyId: string, span: BellGroupSpan): Promise<number> {
    const { count, error } = await this.db
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('agency_id', agencyId)
      .eq('kind', span.kind)
      .eq('actor_id', span.actorId)
      .gte('created_at', span.from)
      .lte('created_at', span.to);
    if (error) throw new DomainError('errors.loadFailed', `Failed to count a notification group: ${error.message}`);
    return count ?? 0;
  }

  /** Sets `read_at` on the caller's unread rows in a grouped line's span. */
  async markSpanRead(userId: string, agencyId: string, span: BellGroupSpan): Promise<void> {
    const { error } = await this.db
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('agency_id', agencyId)
      .eq('kind', span.kind)
      .eq('actor_id', span.actorId)
      .gte('created_at', span.from)
      .lte('created_at', span.to)
      .is('read_at', null);
    if (error) throw new DomainError('errors.saveFailed', `Failed to mark a notification group read: ${error.message}`);
  }

  async actorNames(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const { data, error } = await this.db.from('profiles').select('id, display_name').in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load actors: ${error.message}`);
    return new Map((data ?? []).map((row) => [row.id as string, (row.display_name as string | null) ?? '']));
  }

  /** One `IN` query per type present. A deleted record (or one RLS hides) doesn't resolve. */
  async resolve(agencyId: string, rows: readonly NotificationRow[]): Promise<Targets> {
    const ids = (type: NotificationEntityType) => [...new Set(rows.filter((r) => r.entity_type === type).map((r) => r.entity_id))];
    const targets: Targets = new Map();
    const [inquiries, deals, tasks, properties] = await Promise.all([
      this.inquiries(agencyId, ids('inquiry')),
      this.deals(agencyId, ids('opportunity')),
      this.tasks(agencyId, ids('task')),
      this.properties(agencyId, ids('property')),
    ]);
    for (const [type, found] of [
      ['inquiry', inquiries],
      ['opportunity', deals],
      ['task', tasks],
      ['property', properties],
    ] as const) {
      for (const [id, target] of found) targets.set(`${type}:${id}`, target);
    }
    return targets;
  }

  private async inquiries(agencyId: string, ids: string[]): Promise<[string, NotificationTarget][]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from('inquiries')
      .select('id, caller_name, caller_phone, caller_email, subject, contacts(display_name)')
      .eq('agency_id', agencyId)
      .in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load inquiries: ${error.message}`);
    return (data ?? []).map((row) => {
      const contact = row.contacts as unknown as { display_name: string } | null;
      const title =
        (row.caller_name as string | null) ||
        contact?.display_name ||
        (row.caller_phone as string | null) ||
        (row.caller_email as string | null) ||
        (row.subject as string | null) ||
        '';
      return [row.id as string, { title, href: `/inquiries?id=${row.id}` }];
    });
  }

  private async deals(agencyId: string, ids: string[]): Promise<[string, NotificationTarget][]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db.from('opportunities').select('id, title').eq('agency_id', agencyId).in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load deals: ${error.message}`);
    return (data ?? []).map((row) => [row.id as string, { title: row.title as string, href: `/opportunities/${row.id}` }]);
  }

  /** A task opens where it lives: its deal, inquiry or property, else Today. */
  private async tasks(agencyId: string, ids: string[]): Promise<[string, NotificationTarget][]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db
      .from('tasks')
      .select('id, title, opportunity_id, inquiry_id, property_id')
      .eq('agency_id', agencyId)
      .in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load tasks: ${error.message}`);
    return (data ?? []).map((row) => {
      const href = row.opportunity_id
        ? `/opportunities/${row.opportunity_id}`
        : row.inquiry_id
          ? `/inquiries?id=${row.inquiry_id}`
          : row.property_id
            ? `/properties/${row.property_id}`
            : '/today';
      return [row.id as string, { title: row.title as string, href }];
    });
  }

  private async properties(agencyId: string, ids: string[]): Promise<[string, NotificationTarget][]> {
    if (ids.length === 0) return [];
    const { data, error } = await this.db.from('properties').select('id, code').eq('agency_id', agencyId).in('id', ids);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load properties: ${error.message}`);
    return (data ?? []).map((row) => [row.id as string, { title: `#${row.code}`, href: `/properties/${row.id}` }]);
  }
}
