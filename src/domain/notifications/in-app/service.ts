import type { SupabaseClient } from '@supabase/supabase-js';
import { groupNotifications, groupSpan } from './group';
import { NotificationRepository } from './repository';
import { BELL_ITEMS_SHOWN, BELL_ROWS_READ, type BellGroupSpan, type BellItem, type NotificationKind } from './types';

/** Where a grouped line goes: the list of that kind, filtered to the reader where it can be. */
function groupHref(kind: NotificationKind, userId: string): string {
  switch (kind) {
    case 'deal_assigned':
      return `/opportunities?broker=${userId}`;
    case 'property_assigned':
      return `/properties?broker=${userId}`;
    case 'inquiry_assigned':
      return '/inquiries';
    case 'task_assigned':
      return '/today';
  }
}

export class NotificationService {
  private readonly repo: NotificationRepository;

  constructor(db: SupabaseClient) {
    this.repo = new NotificationRepository(db);
  }

  /** The bell's count, read on each page load and when it opens (rule 15). */
  unreadCount(userId: string, agencyId: string): Promise<number> {
    return this.repo.unreadCount(userId, agencyId);
  }

  /**
   * The newest lines of the bell (rules 13–14). A row whose record is gone is skipped, and
   * marked read if it was unread, so the count never points at nothing.
   */
  async listForUser(userId: string, agencyId: string): Promise<BellItem[]> {
    const rows = await this.repo.listRows(userId, agencyId, BELL_ROWS_READ);
    if (rows.length === 0) return [];
    const [targets, actors] = await Promise.all([
      this.repo.resolve(agencyId, rows),
      this.repo.actorNames([...new Set(rows.flatMap((row) => (row.actor_id ? [row.actor_id] : [])))]),
    ]);

    const gone = rows.filter((row) => !targets.has(`${row.entity_type}:${row.entity_id}`));
    const goneUnread = gone.filter((row) => row.read_at === null).map((row) => row.id);
    if (goneUnread.length > 0) await this.repo.markRead(userId, agencyId, goneUnread);

    const live = rows.filter((row) => targets.has(`${row.entity_type}:${row.entity_id}`));
    // Only the line holding the oldest row read can go on past the read limit (a big handover).
    const oldest = rows.length === BELL_ROWS_READ ? live.at(-1) : undefined;
    return Promise.all(
      groupNotifications(live)
        .slice(0, BELL_ITEMS_SHOWN)
        .map(async (group): Promise<BellItem> => {
          const head = group[0];
          const single = group.length === 1 ? targets.get(`${head.entity_type}:${head.entity_id}`)! : null;
          const truncated = oldest !== undefined && group.at(-1) === oldest;
          const span = groupSpan(group, truncated);
          return {
            ids: group.map((row) => row.id),
            group: span,
            kind: head.kind,
            actorName: head.actor_id ? (actors.get(head.actor_id) ?? null) : null,
            createdAt: head.created_at,
            unread: group.some((row) => row.read_at === null),
            title: single ? single.title : null,
            href: single ? single.href : groupHref(head.kind, userId),
            count: span && truncated ? await this.repo.countSpan(userId, agencyId, span) : group.length,
          };
        }),
    );
  }

  markRead(userId: string, agencyId: string, ids: string[]): Promise<void> {
    return this.repo.markRead(userId, agencyId, ids);
  }

  /** Marks every row of a grouped line read, also those past the rows the bell read. */
  markGroupRead(userId: string, agencyId: string, span: BellGroupSpan): Promise<void> {
    return this.repo.markSpanRead(userId, agencyId, span);
  }

  markAllRead(userId: string, agencyId: string): Promise<void> {
    return this.repo.markRead(userId, agencyId, null);
  }
}
