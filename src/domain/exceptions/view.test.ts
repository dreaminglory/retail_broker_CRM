import { describe, expect, it } from 'vitest';
import type { ExceptionData } from './repository';
import { resolveRules, type ExceptionRuleRow } from './rules';
import { buildExceptionsView } from './view';
import type { ActiveSnooze } from './snooze-service';

const saved = (patch: Partial<ExceptionRuleRow> & { rule_key: string }): ExceptionRuleRow => ({
  enabled: true,
  threshold: 0,
  severity: 'attention',
  updated_by: 'u1',
  updated_at: '2026-11-29T09:14:00Z',
  ...patch,
});

const deal = (id: string) => ({ id, title: id, stage_name: 'New', created_at: '', updated_at: '', assigned_to: null, assigned_to_name: null });

const data = (patch: Partial<ExceptionData> = {}): ExceptionData => ({
  unassignedInquiries: [{ id: 'i1', caller_name: null, subject: null, received_at: '', source_description: null }],
  overdueTasksByBroker: [
    { broker_id: 'b1', broker_name: 'B1', overdue_count: 2, most_overdue_task: null },
    { broker_id: 'b2', broker_name: 'B2', overdue_count: 1, most_overdue_task: null },
  ],
  atRiskOpportunities: [deal('d1')],
  staleOpportunities: [deal('d2'), deal('d3')],
  workloadDistribution: [],
  ownerDeactivated: null,
  ...patch,
});

describe('buildExceptionsView: rules decide what shows (spec rule 12)', () => {
  it('with the defaults, shows the critical inquiry rule first, then the attention rules in today\'s order', () => {
    const view = buildExceptionsView(data(), resolveRules([]));

    expect(view.sections.map((s) => [s.rule, s.severity, s.count])).toEqual([
      ['unassigned_inquiry', 'critical', 1],
      ['overdue_tasks', 'attention', 3],
      ['deal_no_next_action', 'attention', 1],
      ['deal_stale', 'attention', 2],
    ]);
  });

  it('shows "Owner deactivated" only while there is work left, critical, after the inquiries', () => {
    const ownerDeactivated = { items: [{ kind: 'deal' as const, id: 'd9', label: 'x', owner_id: 'o', owner_name: 'O' }], pendingTasks: 0 };
    const view = buildExceptionsView(data({ ownerDeactivated }), resolveRules([]));

    expect(view.sections.slice(0, 2).map((s) => [s.rule, s.count])).toEqual([
      ['unassigned_inquiry', 1],
      ['owner_deactivated', 1],
    ]);
  });

  it('drops a rule that is off', () => {
    const view = buildExceptionsView(data(), resolveRules([saved({ rule_key: 'deal_no_next_action', enabled: false })]));

    expect(view.sections.map((s) => s.rule)).not.toContain('deal_no_next_action');
  });

  it('orders by saved severity: critical, then attention, then info, then today\'s order', () => {
    const view = buildExceptionsView(
      data(),
      resolveRules([
        saved({ rule_key: 'unassigned_inquiry', threshold: 15, severity: 'info' }),
        saved({ rule_key: 'deal_stale', threshold: 7, severity: 'critical' }),
      ]),
    );

    expect(view.sections.map((s) => s.rule)).toEqual(['deal_stale', 'overdue_tasks', 'deal_no_next_action', 'unassigned_inquiry']);
  });

  it('without snoozes, nothing is snoozed', () => {
    expect(buildExceptionsView(data(), resolveRules([])).sections.every((s) => s.snoozed.length === 0)).toBe(true);
  });

  it('carries each rule\'s threshold and unit for its rule line', () => {
    const view = buildExceptionsView(data(), resolveRules([saved({ rule_key: 'unassigned_inquiry', threshold: 60, severity: 'critical' })]));
    const byRule = Object.fromEntries(view.sections.map((s) => [s.rule, s]));

    expect(byRule.unassigned_inquiry).toMatchObject({ threshold: 60, unit: 'minutes' });
    expect(byRule.deal_stale).toMatchObject({ threshold: 7, unit: 'days' });
    expect(byRule.deal_no_next_action).toMatchObject({ threshold: 0, unit: null });
  });
});

describe('buildExceptionsView: snoozed deal items (spec rules 17, 18, AD-071)', () => {
  const NOW = new Date('2026-11-29T10:00:00Z');
  const snooze = (opportunityId: string, patch: Partial<ActiveSnooze> = {}): ActiveSnooze => ({
    id: `s-${opportunityId}`,
    opportunityId,
    ruleKey: 'deal_stale',
    snoozedBy: 'u1',
    snoozedByName: 'Мария',
    snoozedUntil: '2026-12-01T22:00:00Z',
    reason: 'Чака банката',
    createdAt: '2026-11-28T09:00:00Z',
    ...patch,
  });

  it('moves a snoozed deal out of its section\'s count into its snoozed list', () => {
    const view = buildExceptionsView(data(), resolveRules([]), [snooze('d2')], NOW);
    const stale = view.sections.find((s) => s.rule === 'deal_stale')!;

    expect(stale.count).toBe(1);
    expect(stale.snoozed).toEqual([{ ...snooze('d2'), title: 'd2' }]);
  });

  it('applies to whichever deal section the deal is in now (one snooze per deal)', () => {
    const view = buildExceptionsView(data(), resolveRules([]), [snooze('d1', { ruleKey: 'deal_stale' })], NOW);
    const atRisk = view.sections.find((s) => s.rule === 'deal_no_next_action')!;

    expect(atRisk.count).toBe(0);
    expect(atRisk.snoozed.map((s) => s.opportunityId)).toEqual(['d1']);
  });

  it('is back by itself once its date has passed', () => {
    const view = buildExceptionsView(data(), resolveRules([]), [snooze('d2')], new Date('2026-12-01T22:00:00Z'));
    const stale = view.sections.find((s) => s.rule === 'deal_stale')!;

    expect(stale.count).toBe(2);
    expect(stale.snoozed).toEqual([]);
  });

  it('shows again on a rule set to critical (rule 18)', () => {
    const view = buildExceptionsView(
      data(),
      resolveRules([saved({ rule_key: 'deal_stale', threshold: 7, severity: 'critical' })]),
      [snooze('d2')],
      NOW,
    );
    const stale = view.sections.find((s) => s.rule === 'deal_stale')!;

    expect(stale.count).toBe(2);
    expect(stale.snoozed).toEqual([]);
  });

  it('ignores a snooze on a deal that is in no section', () => {
    const view = buildExceptionsView(data(), resolveRules([]), [snooze('gone')], NOW);
    expect(view.sections.flatMap((s) => s.snoozed)).toEqual([]);
  });
});
