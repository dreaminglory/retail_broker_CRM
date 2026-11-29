import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { TaskService } from '@/domain/tasks/service';
import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';
import { ExceptionsRepository } from './repository';
import { resolveRules } from './rules';
import { ExceptionSnoozeService } from './snooze-service';
import { buildExceptionsView } from './view';

const TZ = 'Europe/Sofia';
const DAY = 86_400_000;

/**
 * Snoozing a stale deal on Exceptions (spec work-views rules 17–18, AC-9 service side). The suite
 * makes its own stale Alpha deal owned by the seeded broker, so seeded rows stay as they are.
 */
describeServices('Exceptions: snoozes against the local stack', () => {
  const cleanup = createRowCleanup();
  let admin: SupabaseClient;
  let manager: TestSession;
  let broker: TestSession;
  let dealId: string;

  async function exceptionsAt(now: Date) {
    const rules = resolveRules([]);
    const [data, snoozes] = await Promise.all([
      new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, TZ, rules, now),
      new ExceptionSnoozeService(manager.db).listActive(manager.agencyId, now),
    ]);
    return buildExceptionsView(data, rules, snoozes, now).sections.find((s) => s.rule === 'deal_stale')!;
  }

  const brokerAtRisk = async () =>
    (await new TaskService(broker.db, { timezone: TZ }).listAtRisk(broker.agencyId, broker.userId)).map((o) => o.id);

  beforeAll(async () => {
    admin = adminClient();
    manager = await signInAs('manager@alpha.bg');
    broker = await signInAs('broker@alpha.bg');
    const { data: stage } = await admin.from('stages').select('id').eq('agency_id', manager.agencyId).order('sort_order').limit(1).single();
    const tenDaysAgo = new Date(Date.now() - 10 * DAY).toISOString();
    const { data, error } = await admin
      .from('opportunities')
      .insert({
        agency_id: manager.agencyId, title: `Snooze deal ${Date.now()}`, type: 'buyer', stage_id: stage!.id, status: 'active',
        assigned_to: broker.userId, created_at: tenDaysAgo, updated_at: tenDaysAgo,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    dealId = data.id;
    cleanup.track('opportunities', dealId);
  });

  afterAll(async () => {
    // Snoozes go with the deal (CASCADE).
    await cleanup.run();
  });

  it('a snooze moves the stale deal to Отложени with who, until when and why; Today still shows it; "Върни сега" brings it back (AC-9)', async () => {
    const service = new ExceptionSnoozeService(manager.db);
    expect(await brokerAtRisk()).toContain(dealId);
    // Only this suite's deal: other suites snooze their own Alpha deals meanwhile.
    expect((await exceptionsAt(new Date())).snoozed.map((s) => s.opportunityId)).not.toContain(dealId);

    const dayAfterTomorrow = addDaysToKey(agencyDateKey(TZ), 2);
    const id = await service.snooze({ opportunityId: dealId, ruleKey: 'deal_stale', date: dayAfterTomorrow, reason: 'Чака банката' }, TZ);

    const stale = await exceptionsAt(new Date());
    const snoozed = stale.snoozed.find((s) => s.opportunityId === dealId);
    expect(snoozed).toMatchObject({ id, snoozedBy: manager.userId, reason: 'Чака банката' });
    expect(new Date(snoozed!.snoozedUntil).getTime()).toBeGreaterThan(Date.now() + DAY);
    expect(snoozed!.snoozedByName).not.toBe('');

    // A snooze touches only Exceptions: the deal is still on its owner's Today. (Other suites
    // change the broker's other deals meanwhile, so only this one is compared.)
    expect(await brokerAtRisk()).toContain(dealId);

    // Past its date, it is back by itself.
    const afterDate = new Date(new Date(snoozed!.snoozedUntil).getTime() + 1000);
    expect((await exceptionsAt(afterDate)).snoozed.map((s) => s.opportunityId)).not.toContain(dealId);

    await service.end(id);
    expect((await exceptionsAt(new Date())).snoozed.map((s) => s.opportunityId)).not.toContain(dealId);
    await expect(service.end(id)).rejects.toMatchObject({ code: 'ExceptionsPage.snooze.errors.notFound' });
  });

  it('refuses a broker with the forbidden key', async () => {
    const date = addDaysToKey(agencyDateKey(TZ), 1);
    await expect(new ExceptionSnoozeService(broker.db).snooze({ opportunityId: dealId, ruleKey: 'deal_stale', date }, TZ)).rejects.toMatchObject({
      code: 'errors.forbidden',
    });
  });

  it("another agency's manager reads none of Alpha's snoozes", async () => {
    const date = addDaysToKey(agencyDateKey(TZ), 1);
    const id = await new ExceptionSnoozeService(manager.db).snooze({ opportunityId: dealId, ruleKey: 'deal_stale', date }, TZ);
    const beta = await signInAs('manager@beta.bg');

    expect((await new ExceptionSnoozeService(beta.db).listActive(manager.agencyId)).map((s) => s.id)).not.toContain(id);
    await new ExceptionSnoozeService(manager.db).end(id);
  });
});
