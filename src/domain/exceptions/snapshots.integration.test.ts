import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { NotificationRepository } from '@/domain/notifications/repository';
import { NotificationService } from '@/domain/notifications/service';
import { adminClient, describeServices, signInAs } from '@/test/supabase-test-client';
import { ExceptionsRepository } from './repository';
import { resolveRules } from './rules';
import { ExceptionSnapshotService } from './snapshots';

const TIMEZONE = 'Europe/Sofia';
// A Saturday, 08:10 in Sofia: a snapshot day, not a digest day. Far from other suites' dates.
const SATURDAY = new Date('2031-04-05T05:10:00Z'); // Sofia is UTC+3 in April
const DAY = '2031-04-05';

// Every rule on, at its widest threshold, so the seeded agencies have rows for each.
const WIDEST = resolveRules([
  { rule_key: 'unassigned_inquiry', enabled: true, threshold: 0, severity: 'critical', updated_by: null, updated_at: null },
  { rule_key: 'deal_stale', enabled: true, threshold: 1, severity: 'attention', updated_by: null, updated_at: null },
  { rule_key: 'overdue_tasks', enabled: true, threshold: 0, severity: 'attention', updated_by: null, updated_at: null },
  { rule_key: 'mandate_expiring', enabled: true, threshold: 60, severity: 'attention', updated_by: null, updated_at: null },
  { rule_key: 'deposit_no_contract', enabled: true, threshold: 1, severity: 'critical', updated_by: null, updated_at: null },
]);

describeServices('Exception snapshots against the local stack (AD-086)', () => {
  let admin: SupabaseClient;
  let agencyId: string;

  beforeAll(async () => {
    admin = adminClient();
    const { data, error } = await admin
      .from('agencies')
      .insert({ name: 'Snapshot agency', slug: `snapshot-${Date.now()}` })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    agencyId = data.id;
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.from('exception_snapshots').delete().eq('day', DAY);
    if (agencyId) await admin.from('agencies').delete().eq('id', agencyId);
  });

  it("reads only the given agency in every rule's query, with the service role", async () => {
    const alpha = await signInAs('broker@alpha.bg');
    const repo = new ExceptionsRepository(admin);
    // Today the seed's untouched deals have no next step; by 2031 they are all stale instead.
    for (const now of [new Date(), SATURDAY]) {
      const seeded = await repo.getDashboardData(alpha.agencyId, TIMEZONE, WIDEST, now);
      const own = await repo.getDashboardData(agencyId, TIMEZONE, WIDEST, now);
      expect(own).toMatchObject({
        unassignedInquiries: [],
        overdueTasksByBroker: [],
        atRiskOpportunities: [],
        staleOpportunities: [],
        ownerDeactivated: null,
        expiringMandates: [],
        depositsWithoutContract: [],
      });
      // So an unfiltered query would have shown Alpha's rows here.
      expect(seeded.unassignedInquiries.length + seeded.overdueTasksByBroker.length).toBeGreaterThan(0);
      expect(seeded.ownerDeactivated?.items.length).toBeGreaterThan(0);
      expect(seeded.expiringMandates.length + seeded.depositsWithoutContract.length).toBeGreaterThan(1);
      if (now === SATURDAY) expect(seeded.staleOpportunities.length).toBeGreaterThan(0);
      else expect(seeded.atRiskOpportunities.length).toBeGreaterThan(0);
    }
  });

  it('records the day once per key, however often it runs', async () => {
    const service = new ExceptionSnapshotService(admin);
    await admin.from('inquiries').insert([{ agency_id: agencyId, caller_name: 'A' }, { agency_id: agencyId, caller_name: 'B' }]);

    await service.record(agencyId, TIMEZONE, SATURDAY);
    const again = await service.record(agencyId, TIMEZONE, SATURDAY);

    const { data } = await admin
      .from('exception_snapshots')
      .select('rule, broker_id, open_count, critical_count')
      .eq('agency_id', agencyId)
      .eq('day', DAY);
    expect(data).toHaveLength(again);
    // Made now, so years old at the 2031 clock: open, and the rule is critical by default.
    expect(data!.find((row) => row.rule === 'unassigned_inquiry')).toEqual({
      rule: 'unassigned_inquiry', broker_id: null, open_count: 2, critical_count: 2,
    });
    expect(new Set(data!.map((row) => `${row.rule}:${row.broker_id}`)).size).toBe(data!.length);
  });

  it('a Saturday run takes the snapshot and sends no digest', async () => {
    const alpha = await signInAs('broker@alpha.bg');
    // The open inquiries the test above made: this run has to write the agency's rows again.
    await admin.from('exception_snapshots').delete().eq('agency_id', agencyId).eq('day', DAY);

    // The run reads every agency, and other suites make and delete agencies of their own in
    // parallel: one deleted between the read and its snapshot fails, rightly. So a failure is
    // allowed only for an agency that is gone, and the agencies this test knows must be written.
    const failedIds: string[] = [];
    const logged = vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
      const id = /^Exception snapshot failed for agency ([0-9a-f-]{36}):/.exec(String(message))?.[1];
      if (id) failedIds.push(id);
    });
    let snapshots;
    try {
      snapshots = await new ExceptionSnapshotService(admin).runDueAgencies(SATURDAY);
    } finally {
      logged.mockRestore();
    }
    expect(snapshots.due).toBeGreaterThanOrEqual(3);
    expect(failedIds).toHaveLength(snapshots.failed);
    if (failedIds.length > 0) {
      const { data: stillThere } = await admin.from('agencies').select('id').in('id', failedIds);
      expect(stillThere).toEqual([]);
    }
    const { data: written } = await admin.from('exception_snapshots').select('agency_id').eq('day', DAY).in('agency_id', [agencyId, alpha.agencyId]);
    expect(new Set(written!.map((row) => row.agency_id))).toEqual(new Set([agencyId, alpha.agencyId]));

    const sent: string[] = [];
    const digest = await new NotificationService(
      new NotificationRepository(admin),
      { send: async (message) => { sent.push(message.to); return { ok: true, providerId: 'x' }; } },
      'http://localhost:3000',
    ).runDueAgencies(SATURDAY);
    expect(digest.due).toBe(0);
    expect(sent).toEqual([]);
  });
});
