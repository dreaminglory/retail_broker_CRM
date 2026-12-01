import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';
import { ExceptionsRepository, type ExceptionData } from './repository';
import { resolveRules } from './rules';
import { ExceptionSnoozeService, type ActiveSnooze } from './snooze-service';
import { buildExceptionsView, type ExceptionFilters } from './view';

const TZ = 'Europe/Sofia';
const DAY = 86_400_000;

type Snapshot = { data: ExceptionData; snoozes: ActiveSnooze[]; now: Date };

/**
 * Tiles, chips, "Само моите" and the by-broker panel on the seed (spec work-views rules 13–16,
 * AC-8). Other suites write Alpha's deals, inquiries and snoozes while this one runs, so every
 * check builds its views from one load (a snapshot) and counts its rows by hand from that same
 * load: two loads may differ. The suite adds one stale deal owned by the Alpha manager and snoozes
 * an ownerless one of its own, so the seeded rows stay as they are.
 */
describeServices('Exceptions: tiles and filters against the local stack', () => {
  const cleanup = createRowCleanup();
  let admin: SupabaseClient;
  let manager: TestSession;
  let mineId: string;
  let snoozedId: string;
  const rules = resolveRules([]);

  async function load(): Promise<Snapshot> {
    const now = new Date();
    const [data, snoozes] = await Promise.all([
      new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, TZ, rules, now),
      new ExceptionSnoozeService(manager.db).listActive(manager.agencyId, now),
    ]);
    return { data, snoozes, now };
  }

  const view = ({ data, snoozes, now }: Snapshot, filters: ExceptionFilters = {}) =>
    buildExceptionsView(data, rules, snoozes, now, { ...filters, userId: manager.userId });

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

  it('the tiles and chips match a hand count of the loaded rows; the snoozed deal is in Отложени only', async () => {
    const snap = await load();
    const v = view(snap);
    const { data } = snap;
    const snoozed = v.sections.flatMap((s) => s.snoozed.map((x) => x.opportunityId));
    const deals = [...data.atRiskOpportunities, ...data.staleOpportunities].filter((d) => !snoozed.includes(d.id)).length;
    // Owner-deactivated rows (another suite may leave one meanwhile) count under their own kind.
    const gone = data.ownerDeactivated?.items ?? [];
    const goneOf = (kind: string) => gone.filter((item) => item.kind === kind).length;
    // The property-deal rules (other suites may add rows meanwhile): deposits are deals, mandates properties.
    const deposits = data.depositsWithoutContract.length;
    const mandates = data.expiringMandates.length;

    expect(snoozed).toContain(snoozedId);
    expect(v.chips).toEqual({
      all: data.unassignedInquiries.length + data.overdueTasksByBroker.length + deals + gone.length + deposits + mandates,
      inquiry: data.unassignedInquiries.length + goneOf('inquiry'),
      task: data.overdueTasksByBroker.length + goneOf('task'),
      deal: deals + goneOf('deal') + deposits,
      property: goneOf('property') + mandates,
    });
    expect(v.tiles.open).toBe(v.chips.all);
    // At the default rules the critical sections are the unassigned inquiries, Owner deactivated and the deposits.
    expect(v.tiles.critical).toBe(data.unassignedInquiries.length + gone.length + deposits);
    expect(v.tiles.snoozed).toBe(snoozed.length);
  });

  it('"Само моите" as the manager: their own rows only, no unassigned inquiries', async () => {
    const snap = await load();
    const v = view(snap, { mine: true });
    const mineDeals = [...v.data.atRiskOpportunities, ...v.data.staleOpportunities];

    expect(mineDeals.map((d) => d.id)).toContain(mineId);
    expect(mineDeals.every((d) => d.assigned_to === manager.userId)).toBe(true);
    expect(v.data.overdueTasksByBroker.every((b) => b.broker_id === manager.userId)).toBe(true);
    expect(v.data.unassignedInquiries).toEqual([]);
    expect(v.chips.inquiry).toBe(0);
    // The suite's snoozed deal has no owner: not mine.
    expect(v.sections.flatMap((s) => s.snoozed).map((s) => s.opportunityId)).not.toContain(snoozedId);
  });

  it('selecting a by-broker row shows exactly that row\'s count (AC-8)', async () => {
    const snap = await load();
    const all = view(snap);

    expect(all.byBroker.reduce((sum, row) => sum + row.count, 0)).toBe(all.chips.all);
    for (const row of all.byBroker) {
      const one = view(snap, { broker: row.id });
      expect(one.broker).toBe(row.id);
      expect(one.chips.all).toBe(row.count);
    }
  });

  it('?kind=deal keeps only deal sections; the chips stay whole', async () => {
    const snap = await load();
    const all = view(snap);
    const deals = view(snap, { kind: 'deal' });

    expect(deals.chips).toEqual(all.chips);
    expect(deals.sections.every((s) => ['deal_stale', 'deal_no_next_action', 'owner_deactivated', 'deposit_no_contract'].includes(s.rule))).toBe(true);
    expect(deals.data.unassignedInquiries).toEqual([]);
  });
});
