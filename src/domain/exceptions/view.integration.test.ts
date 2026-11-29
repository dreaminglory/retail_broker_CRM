import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';
import { ExceptionsRepository } from './repository';
import { resolveRules } from './rules';
import { ExceptionSnoozeService } from './snooze-service';
import { buildExceptionsView, type ExceptionFilters } from './view';

const TZ = 'Europe/Sofia';
const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * Tiles, chips and "Само моите" on the seed (spec work-views rules 13–15, AC-8): the view's counts
 * against counts taken straight from the tables. The suite adds one stale deal owned by the Alpha
 * manager and snoozes one of its own, so the seeded rows stay as they are.
 */
describeServices('Exceptions: tiles and filters against the local stack', () => {
  const cleanup = createRowCleanup();
  let admin: SupabaseClient;
  let manager: TestSession;
  let mineId: string;
  let snoozedId: string;

  async function view(filters: ExceptionFilters = {}) {
    const now = new Date();
    const rules = resolveRules([]);
    const [data, snoozes] = await Promise.all([
      new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, TZ, rules, now),
      new ExceptionSnoozeService(manager.db).listActive(manager.agencyId, now),
    ]);
    return buildExceptionsView(data, rules, snoozes, now, { ...filters, userId: manager.userId });
  }

  /** The default rules by hand: new unassigned over 15 min, brokers with a task over 1 day late, active deals with no next action. */
  async function handCount(owner?: string) {
    const now = Date.now();
    const inquiries = owner
      ? 0
      : (
          await admin.from('inquiries').select('id', { count: 'exact', head: true })
            .eq('agency_id', manager.agencyId).eq('status', 'new').is('assigned_to', null)
            .lt('received_at', new Date(now - 15 * MINUTE).toISOString())
        ).count ?? 0;
    const { data: lateAll } = await admin.from('tasks').select('assigned_to').eq('agency_id', manager.agencyId).eq('status', 'pending')
      .not('assigned_to', 'is', null).lt('due_at', new Date(now - DAY).toISOString());
    const late = (lateAll ?? []).filter((t) => !owner || t.assigned_to === owner);
    const { data: dealsAll } = await admin.from('opportunities').select('assigned_to')
      .eq('agency_id', manager.agencyId).eq('status', 'active').is('next_action_at', null);
    const deals = (dealsAll ?? []).filter((d) => !owner || d.assigned_to === owner).length;
    const { data: gone } = await admin.from('agency_memberships').select('user_id').eq('agency_id', manager.agencyId).eq('status', 'deactivated');
    return { inquiries, brokers: new Set(late.map((t) => t.assigned_to)).size, deals, deactivated: (gone ?? []).length };
  }

  beforeAll(async () => {
    admin = adminClient();
    manager = await signInAs('manager@alpha.bg');
    const { data: stage } = await admin.from('stages').select('id').eq('agency_id', manager.agencyId).order('sort_order').limit(1).single();
    const tenDaysAgo = new Date(Date.now() - 10 * DAY).toISOString();
    const deal = async (title: string, assigned_to: string | null) => {
      const { data, error } = await admin.from('opportunities').insert({
        agency_id: manager.agencyId, title, type: 'buyer', stage_id: stage!.id, status: 'active',
        assigned_to, created_at: tenDaysAgo, updated_at: tenDaysAgo,
      }).select('id').single();
      if (error) throw new Error(error.message);
      cleanup.track('opportunities', data.id);
      return data.id as string;
    };
    mineId = await deal(`Tiles mine ${Date.now()}`, manager.userId);
    snoozedId = await deal(`Tiles snoozed ${Date.now()}`, null);
    await new ExceptionSnoozeService(manager.db).snooze(
      { opportunityId: snoozedId, ruleKey: 'deal_stale', date: addDaysToKey(agencyDateKey(TZ), 3) },
      TZ,
    );
  });

  afterAll(async () => {
    await cleanup.run();
  });

  it('the tiles and chips match a hand count; the snoozed deal is in Отложени only', async () => {
    const v = await view();
    const hand = await handCount();
    if (hand.deactivated > 0) return; // the seed has no deactivated member; another suite may add one for a moment

    expect(v.chips.inquiry).toBe(hand.inquiries);
    expect(v.chips.task).toBe(hand.brokers);
    expect(v.chips.deal).toBe(hand.deals - 1);
    expect(v.chips.all).toBe(hand.inquiries + hand.brokers + hand.deals - 1);
    expect(v.tiles.open).toBe(v.chips.all);
    expect(v.tiles.critical).toBe(hand.inquiries);
    expect(v.tiles.snoozed).toBeGreaterThanOrEqual(1);
    expect(v.sections.flatMap((s) => s.snoozed).map((s) => s.opportunityId)).toContain(snoozedId);
  });

  it('"Само моите" as the manager: their one deal and their own late tasks, no unassigned inquiries', async () => {
    const v = await view({ mine: true });
    const hand = await handCount(manager.userId);

    expect(v.chips).toMatchObject({ inquiry: 0, deal: hand.deals, task: hand.brokers });
    expect(v.data.unassignedInquiries).toEqual([]);
    expect([...v.data.atRiskOpportunities, ...v.data.staleOpportunities].map((d) => d.id)).toContain(mineId);
    expect(v.sections.flatMap((s) => s.snoozed)).toEqual([]);
  });

  it('selecting a by-broker row shows exactly that row\'s count (AC-8)', async () => {
    const all = await view();
    for (const row of all.byBroker) {
      const one = await view({ broker: row.id });
      expect(one.chips.all).toBe(row.count);
      expect(one.broker).toBe(row.id);
    }
    expect(all.byBroker.reduce((sum, row) => sum + row.count, 0)).toBe(all.chips.all);
  });

  it('?kind=deal keeps only deal sections; the chips stay whole', async () => {
    const all = await view();
    const deals = await view({ kind: 'deal' });

    expect(deals.chips).toEqual(all.chips);
    expect(deals.sections.map((s) => s.rule).every((r) => r === 'deal_stale' || r === 'deal_no_next_action' || r === 'owner_deactivated')).toBe(true);
    expect(deals.data.unassignedInquiries).toEqual([]);
  });
});
