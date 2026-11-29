import { describe, expect, it } from 'vitest';
import type { ExceptionData } from './repository';
import { resolveRules, type ExceptionRuleRow } from './rules';
import { buildExceptionsView } from './view';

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

  it('carries each rule\'s threshold and unit for its rule line', () => {
    const view = buildExceptionsView(data(), resolveRules([saved({ rule_key: 'unassigned_inquiry', threshold: 60, severity: 'critical' })]));
    const byRule = Object.fromEntries(view.sections.map((s) => [s.rule, s]));

    expect(byRule.unassigned_inquiry).toMatchObject({ threshold: 60, unit: 'minutes' });
    expect(byRule.deal_stale).toMatchObject({ threshold: 7, unit: 'days' });
    expect(byRule.deal_no_next_action).toMatchObject({ threshold: 0, unit: null });
  });
});
