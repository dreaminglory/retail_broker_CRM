import type { SupabaseClient } from '@supabase/supabase-js';
import { assembleRecent } from './assemble';
import { RecentViewRepository } from './repository';
import { RECENT_ITEMS_SHOWN, type RecentEntityType, type RecentItem } from './types';

/** All the views the table keeps, so dropped records can be replaced by older ones. */
const VIEWS_KEPT = 20;

export class RecentViewService {
  private readonly repo: RecentViewRepository;

  constructor(db: SupabaseClient) {
    this.repo = new RecentViewRepository(db);
  }

  /** The sidebar's "Последно отворени" (FR-SHL-02). */
  async list(userId: string, agencyId: string, limit = RECENT_ITEMS_SHOWN): Promise<RecentItem[]> {
    const views = await this.repo.listViews(userId, agencyId, VIEWS_KEPT);
    if (views.length === 0) return [];
    return assembleRecent(views, await this.repo.resolve(agencyId, views), limit);
  }

  /** The RPC checks the record is in the caller's agency and keeps the newest 20. */
  async record(type: RecentEntityType, id: string): Promise<void> {
    await this.repo.record(type, id);
  }
}
