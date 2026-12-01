import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { adminClient, createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { ExceptionsRepository } from './repository';
import { RULE_DEFINITIONS, RULE_KEYS, type RuleKey, type Severity } from './rules';
import { ExceptionRulesRepository } from './rules-repository';
import { buildExceptionsView } from './view';

const TZ = 'Europe/Sofia';
const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * Rules drive Exceptions (spec work-views rule 12, AC-6 data side). The suite adds its own deal
 * and inquiries to Alpha and saves rules as the Alpha manager, removing them afterwards so the
 * agency is back at its defaults. Other suites pass their rules explicitly and never read these.
 */
describeServices('Exceptions: saved rules against the local stack', () => {
  const cleanup = createRowCleanup();
  let admin: SupabaseClient;
  let manager: TestSession;
  let fourDayDealId: string;
  let twentyMinInquiryId: string;
  let twoMinInquiryId: string;

  async function load() {
    const rules = await new ExceptionRulesRepository(manager.db).resolve(manager.agencyId);
    const data = await new ExceptionsRepository(manager.db).getDashboardData(manager.agencyId, TZ, rules);
    return { rules, data, view: buildExceptionsView(data, rules) };
  }

  async function save(rows: { rule_key: RuleKey; enabled?: boolean; threshold?: number; severity?: Severity }[]) {
    const { error } = await manager.db.from('exception_rules').upsert(
      rows.map((row) => ({
        agency_id: manager.agencyId,
        enabled: true,
        threshold: 0,
        severity: 'attention',
        updated_by: manager.userId,
        ...row,
      })),
    );
    if (error) throw new Error(error.message);
  }

  beforeAll(async () => {
    admin = adminClient();
    manager = await signInAs('manager@alpha.bg');
    const stamp = Date.now();
    const insert = async (table: string, row: Record<string, unknown>) => {
      const { data, error } = await admin.from(table).insert(row).select('id').single();
      if (error) throw new Error(`${table}: ${error.message}`);
      cleanup.track(table, data.id as string);
      return data.id as string;
    };
    const { data: stage } = await admin.from('stages').select('id').eq('agency_id', manager.agencyId).order('sort_order').limit(1).single();
    const fourDaysAgo = new Date(Date.now() - 4 * DAY).toISOString();
    fourDayDealId = await insert('opportunities', {
      agency_id: manager.agencyId, title: `Rules deal ${stamp}`, type: 'buyer', stage_id: stage!.id, status: 'active',
      created_at: fourDaysAgo, updated_at: fourDaysAgo,
    });
    twentyMinInquiryId = await insert('inquiries', {
      agency_id: manager.agencyId, status: 'new', caller_name: `Rules 20 min ${stamp}`, received_at: new Date(Date.now() - 20 * MINUTE).toISOString(),
    });
    twoMinInquiryId = await insert('inquiries', {
      agency_id: manager.agencyId, status: 'new', caller_name: `Rules 2 min ${stamp}`, received_at: new Date(Date.now() - 2 * MINUTE).toISOString(),
    });
  });

  afterEach(async () => {
    await admin.from('exception_rules').delete().eq('agency_id', manager.agencyId);
  });

  afterAll(async () => {
    await cleanup.run();
  });

  it('with no saved rows: the defaults, a 4-day-old deal without a next step, inquiries waiting over 15 minutes only', async () => {
    const { rules, data, view } = await load();

    expect(RULE_KEYS.every((key) => rules[key].updatedAt === null)).toBe(true);
    expect(data.atRiskOpportunities.map((o) => o.id)).toContain(fourDayDealId);
    expect(data.staleOpportunities.map((o) => o.id)).not.toContain(fourDayDealId);
    const inquiries = data.unassignedInquiries.map((i) => i.id);
    expect(inquiries).toContain(twentyMinInquiryId);
    expect(inquiries).not.toContain(twoMinInquiryId);
    expect(view.sections[0]).toMatchObject({ rule: 'unassigned_inquiry', severity: 'critical', threshold: 15 });
  });

  it('"Stale deal" at 3 days moves the 4-day-old deal to Stale; "Unassigned inquiry" at 60 minutes hides the 20-minute one (AC-6)', async () => {
    await save([
      { rule_key: 'deal_stale', threshold: 3 },
      { rule_key: 'unassigned_inquiry', threshold: 60, severity: 'critical' },
    ]);
    const { rules, data } = await load();

    expect(rules.deal_stale).toMatchObject({ threshold: 3, updatedBy: manager.userId });
    expect(data.staleOpportunities.map((o) => o.id)).toContain(fourDayDealId);
    expect(data.atRiskOpportunities.map((o) => o.id)).not.toContain(fourDayDealId);
    expect(data.unassignedInquiries.map((i) => i.id)).not.toContain(twentyMinInquiryId);
  });

  it('"Deal without next step" off hides its section; a saved severity reorders the cards', async () => {
    await save([
      { rule_key: 'deal_no_next_action', enabled: false },
      { rule_key: 'overdue_tasks', threshold: 0, severity: 'critical' },
      { rule_key: 'unassigned_inquiry', threshold: 15, severity: 'info' },
    ]);
    const { data, view } = await load();

    expect(data.atRiskOpportunities).toEqual([]);
    const order = view.sections.map((s) => s.rule);
    expect(order).not.toContain('deal_no_next_action');
    // Another suite may leave a critical "Owner deactivated" card meanwhile, so compare positions.
    // No deal rule is set to critical here: the snooze suite snoozes Alpha deals meanwhile.
    expect(order.indexOf('overdue_tasks')).toBeLessThan(order.indexOf('deal_stale'));
    expect(order.at(-1)).toBe('unassigned_inquiry');
  });

  it('saveAll writes a row per rule in the saver’s name; lastChange names them (spec rule 19)', async () => {
    const repo = new ExceptionRulesRepository(manager.db);
    const rules = RULE_KEYS.map((key) => ({ key, enabled: key !== 'deal_no_next_action', threshold: key === 'deal_stale' ? 3 : key === 'unassigned_inquiry' ? 30 : RULE_DEFINITIONS[key].defaultThreshold, severity: 'attention' as const }));
    await repo.saveAll(manager.agencyId, manager.userId, rules);

    const rows = await repo.findAll(manager.agencyId);
    expect(rows).toHaveLength(RULE_KEYS.length);
    expect(rows.every((row) => row.updated_by === manager.userId)).toBe(true);
    const resolved = await repo.resolve(manager.agencyId);
    expect(resolved.deal_stale.threshold).toBe(3);
    expect(resolved.deal_no_next_action.enabled).toBe(false);
    expect(resolved.unassigned_inquiry.threshold).toBe(30);

    const last = await repo.lastChange(manager.agencyId);
    expect(last?.by).toBe(manager.userId);
    expect(last?.name).toBeTruthy();
    expect(new Date(last!.at).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('lastChange is null while every rule is at its default', async () => {
    expect(await new ExceptionRulesRepository(manager.db).lastChange(manager.agencyId)).toBeNull();
  });

  it('saveAll as a broker is refused', async () => {
    const broker = await signInAs('broker@alpha.bg');
    const rules = RULE_KEYS.map((key) => ({ key, enabled: true, threshold: RULE_DEFINITIONS[key].defaultThreshold, severity: 'attention' as const }));
    await expect(new ExceptionRulesRepository(broker.db).saveAll(broker.agencyId, broker.userId, rules)).rejects.toMatchObject({ code: 'errors.saveFailed' });
    expect(await new ExceptionRulesRepository(manager.db).findAll(manager.agencyId)).toEqual([]);
  });

  it('a broker reads the rules but cannot save them', async () => {
    await save([{ rule_key: 'unassigned_inquiry', threshold: 30, severity: 'critical' }]);
    const broker = await signInAs('broker@alpha.bg');

    expect((await new ExceptionRulesRepository(broker.db).resolve(broker.agencyId)).unassigned_inquiry.threshold).toBe(30);
    const { error } = await broker.db.from('exception_rules').upsert({
      agency_id: broker.agencyId, rule_key: 'unassigned_inquiry', enabled: true, threshold: 0, severity: 'critical', updated_by: broker.userId,
    });
    expect(error).not.toBeNull();
  });
});
