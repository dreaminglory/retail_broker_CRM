import { describe, expect, it } from 'vitest';
import type { ExceptionData } from './repository';
import { resolveRules } from './rules';
import type { ActiveSnooze } from './snooze-service';
import { snapshotRows } from './snapshots';

const NOW = new Date('2026-12-07T06:10:00Z');

const empty: ExceptionData = {
  unassignedInquiries: [],
  overdueTasksByBroker: [],
  staleOpportunities: [],
  atRiskOpportunities: [],
  workloadDistribution: [],
  ownerDeactivated: null,
  expiringMandates: [],
  depositsWithoutContract: [],
} as unknown as ExceptionData;

const deal = (id: string, assigned_to: string | null) => ({
  id, title: id, stage_name: 's', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
  assigned_to, assigned_to_name: assigned_to,
});

const snooze = (opportunityId: string): ActiveSnooze =>
  ({ id: `s-${opportunityId}`, opportunityId, ruleKey: 'deal_stale', snoozedUntil: '2026-12-20T00:00:00Z' }) as ActiveSnooze;

const byKey = (rows: ReturnType<typeof snapshotRows>) =>
  Object.fromEntries(rows.map((r) => [`${r.rule}:${r.broker_id ?? 'none'}`, [r.open_count, r.critical_count]]));

describe('snapshotRows', () => {
  it('writes a no-owner row for every enabled rule, so an empty day is still a day', () => {
    const rows = snapshotRows(empty, resolveRules([]), [], NOW);
    // owner_deactivated is always on; mandate and deposit rules are on by default too.
    expect(new Set(rows.map((r) => r.rule))).toEqual(
      new Set(['unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks', 'owner_deactivated', 'mandate_expiring', 'deposit_no_contract']),
    );
    expect(rows.every((r) => r.broker_id === null && r.open_count === 0 && r.critical_count === 0)).toBe(true);
  });

  it('counts each rule by responsible member, as the sections count, with critical counts', () => {
    const data = {
      ...empty,
      unassignedInquiries: [{ id: 'i1' }, { id: 'i2' }],
      overdueTasksByBroker: [{ broker_id: 'a', broker_name: 'A', overdue_count: 3, most_overdue_task: null }],
      atRiskOpportunities: [deal('d1', 'a'), deal('d2', 'b'), deal('d3', null)],
      staleOpportunities: [deal('d4', 'a'), deal('d5', 'a')],
    } as unknown as ExceptionData;
    const rows = byKey(snapshotRows(data, resolveRules([]), [], NOW));
    // unassigned_inquiry is critical by default.
    expect(rows['unassigned_inquiry:none']).toEqual([2, 2]);
    expect(rows['overdue_tasks:a']).toEqual([3, 0]);
    expect(rows['deal_no_next_action:a']).toEqual([1, 0]);
    expect(rows['deal_no_next_action:b']).toEqual([1, 0]);
    expect(rows['deal_no_next_action:none']).toEqual([1, 0]);
    expect(rows['deal_stale:a']).toEqual([2, 0]);
    expect(rows['deal_stale:none']).toEqual([0, 0]);
  });

  it('leaves snoozed deals out, unless the rule is critical', () => {
    const data = { ...empty, staleOpportunities: [deal('d4', 'a'), deal('d5', 'a')] } as unknown as ExceptionData;
    expect(byKey(snapshotRows(data, resolveRules([]), [snooze('d4')], NOW))['deal_stale:a']).toEqual([1, 0]);

    const critical = resolveRules([{ rule_key: 'deal_stale', enabled: true, threshold: 14, severity: 'critical', updated_by: null, updated_at: null }]);
    expect(byKey(snapshotRows(data, critical, [snooze('d4')], NOW))['deal_stale:a']).toEqual([2, 2]);
  });

  it('ignores a snooze that has run out', () => {
    const data = { ...empty, staleOpportunities: [deal('d4', 'a')] } as unknown as ExceptionData;
    const lapsed = { ...snooze('d4'), snoozedUntil: '2026-12-01T00:00:00Z' };
    expect(byKey(snapshotRows(data, resolveRules([]), [lapsed], NOW))['deal_stale:a']).toEqual([1, 0]);
  });

  it('skips a rule that is off', () => {
    const off = resolveRules([{ rule_key: 'deal_stale', enabled: false, threshold: 14, severity: 'attention', updated_by: null, updated_at: null }]);
    expect(snapshotRows(empty, off, [], NOW).some((r) => r.rule === 'deal_stale')).toBe(false);
  });

  it("counts a deactivated member's left work under them", () => {
    const data = {
      ...empty,
      ownerDeactivated: { items: [{ kind: 'deal', id: 'x', label: 'x', owner_id: 'gone', owner_name: 'G' }, { kind: 'task', id: 'y', label: 'y', owner_id: 'gone', owner_name: 'G' }] },
      expiringMandates: [{ id: 'm', assigned_to: 'a' }],
      depositsWithoutContract: [{ id: 'o', assigned_to: null }],
    } as unknown as ExceptionData;
    const rows = byKey(snapshotRows(data, resolveRules([]), [], NOW));
    expect(rows['owner_deactivated:gone']).toEqual([2, 2]);
    expect(rows['mandate_expiring:a'][0]).toBe(1);
    expect(rows['deposit_no_contract:none'][0]).toBe(1);
  });
});
