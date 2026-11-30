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
  expiringMandates: [],
  depositsWithoutContract: [],
  ...patch,
});

describe('buildExceptionsView: rules decide what shows (spec rule 12)', () => {
  it('with the defaults, shows the critical inquiry rule first, then the attention rules in today\'s order', () => {
    const view = buildExceptionsView(data(), resolveRules([]));

    expect(view.sections.map((s) => [s.rule, s.severity, s.count])).toEqual([
      ['unassigned_inquiry', 'critical', 1],
      ['deposit_no_contract', 'critical', 0],
      ['overdue_tasks', 'attention', 3],
      ['deal_no_next_action', 'attention', 1],
      ['deal_stale', 'attention', 2],
      ['mandate_expiring', 'attention', 0],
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

    expect(view.sections.map((s) => s.rule)).toEqual([
      'deposit_no_contract',
      'deal_stale',
      'overdue_tasks',
      'deal_no_next_action',
      'mandate_expiring',
      'unassigned_inquiry',
    ]);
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

describe('buildExceptionsView: tiles, chips and "Само моите" (spec rules 13-15)', () => {
  const NOW = new Date('2026-11-29T10:00:00Z');
  const owned = (id: string, assigned_to: string | null, at: string) => ({ ...deal(id), assigned_to, created_at: at, updated_at: at });
  const fixture = () =>
    data({
      unassignedInquiries: [{ id: 'i1', caller_name: 'Иван', subject: null, received_at: '2026-11-29T09:00:00Z', source_description: null }],
      overdueTasksByBroker: [
        { broker_id: 'me', broker_name: 'Аз', overdue_count: 4, most_overdue_task: { id: 't1', title: 'T1', due_at: '2026-11-20T09:00:00Z' } },
        { broker_id: 'b2', broker_name: 'B2', overdue_count: 1, most_overdue_task: { id: 't2', title: 'T2', due_at: '2026-11-27T09:00:00Z' } },
      ],
      atRiskOpportunities: [owned('d1', 'b2', '2026-11-25T09:00:00Z')],
      staleOpportunities: [owned('d2', 'me', '2026-11-10T09:00:00Z'), owned('d3', null, '2026-11-15T09:00:00Z')],
      ownerDeactivated: {
        items: [
          { kind: 'property', id: 'p1', label: '#1', owner_id: 'gone', owner_name: 'G' },
          { kind: 'deal', id: 'd9', label: 'D9', owner_id: 'gone', owner_name: 'G' },
        ],
        pendingTasks: 0,
      },
    });
  const snooze: ActiveSnooze = {
    id: 's1', opportunityId: 'd3', ruleKey: 'deal_stale', snoozedBy: 'me', snoozedByName: 'Аз',
    snoozedUntil: '2026-12-04T22:00:00Z', reason: null, createdAt: '2026-11-28T09:00:00Z',
  };

  it('counts each row once: a broker\'s overdue count is one task item; snoozed deals only in Отложени (rule 13)', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [snooze], NOW);

    // Rows: i1 · p1, d9 · me, b2 · d1 · d2 (d3 snoozed). Critical: unassigned + owner deactivated.
    expect(view.tiles).toEqual({
      critical: 3,
      open: 7,
      openRules: 5,
      snoozed: 1,
      snoozedLatest: '2026-12-04T22:00:00Z',
      oldest: { kind: 'deal', label: 'd2', days: 19 },
    });
  });

  it('Всички equals the sum of the chips; owner-deactivated rows count under their own kind (rule 14)', () => {
    const { chips } = buildExceptionsView(fixture(), resolveRules([]), [snooze], NOW);

    expect(chips).toEqual({ all: 7, deal: 3, inquiry: 1, task: 2, property: 1 });
    expect(chips.deal + chips.inquiry + chips.task + chips.property).toBe(chips.all);
  });

  it('?kind=deal keeps the deal sections and the owner-deactivated deal rows only; tiles and chips stay whole', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [snooze], NOW, { kind: 'deal' });

    expect(view.sections.map((s) => [s.rule, s.count])).toEqual([
      ['owner_deactivated', 1],
      ['deposit_no_contract', 0],
      ['deal_no_next_action', 1],
      ['deal_stale', 1],
    ]);
    expect(view.data.ownerDeactivated?.items.map((i) => i.id)).toEqual(['d9']);
    expect(view.data.unassignedInquiries).toEqual([]);
    expect(view.chips.all).toBe(7);
    expect(view.tiles.open).toBe(7);
  });

  it('?kind=inquiry with no inquiry left in owner-deactivated drops that section', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [], NOW, { kind: 'inquiry' });
    expect(view.sections.map((s) => s.rule)).toEqual(['unassigned_inquiry']);
  });

  it('"Само моите" keeps my deals and my overdue count, no unassigned inquiries; tiles and chips follow (rule 15)', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [snooze], NOW, { mine: true, userId: 'me' });

    expect(view.chips).toEqual({ all: 2, deal: 1, inquiry: 0, task: 1, property: 0 });
    expect(view.tiles).toMatchObject({ critical: 0, open: 2, openRules: 2, snoozed: 0, snoozedLatest: null });
    expect(view.sections.map((s) => [s.rule, s.count])).toEqual([
      ['unassigned_inquiry', 0],
      ['deposit_no_contract', 0],
      ['overdue_tasks', 4],
      ['deal_no_next_action', 0],
      ['deal_stale', 1],
      ['mandate_expiring', 0],
    ]);
    expect(view.data.overdueTasksByBroker.map((b) => b.broker_id)).toEqual(['me']);
  });

  it('a manager who owns one stale deal sees 1 under "Само моите"', () => {
    const only = data({
      overdueTasksByBroker: [],
      atRiskOpportunities: [],
      staleOpportunities: [owned('d2', 'me', '2026-11-10T09:00:00Z'), owned('d5', 'b2', '2026-11-10T09:00:00Z')],
    });
    const view = buildExceptionsView(only, resolveRules([]), [], NOW, { mine: true, userId: 'me' });

    expect(view.tiles.open).toBe(1);
    expect(view.data.unassignedInquiries).toEqual([]);
  });

  it('with nothing open, the oldest tile is empty', () => {
    const empty = data({ unassignedInquiries: [], overdueTasksByBroker: [], atRiskOpportunities: [], staleOpportunities: [] });
    const view = buildExceptionsView(empty, resolveRules([]), [], NOW);

    expect(view.tiles).toMatchObject({ critical: 0, open: 0, openRules: 0, oldest: null });
  });
});

describe('buildExceptionsView: the by-broker panel (spec rule 16)', () => {
  const NOW = new Date('2026-11-29T10:00:00Z');
  const owned = (id: string, assigned_to: string | null, name: string | null) => ({
    ...deal(id), assigned_to, assigned_to_name: name, created_at: '2026-11-20T09:00:00Z', updated_at: '2026-11-20T09:00:00Z',
  });
  const fixture = () =>
    data({
      unassignedInquiries: [{ id: 'i1', caller_name: 'Иван', subject: null, received_at: '2026-11-29T09:00:00Z', source_description: null }],
      overdueTasksByBroker: [{ broker_id: 'b2', broker_name: 'Бойко', overdue_count: 3, most_overdue_task: null }],
      atRiskOpportunities: [owned('d1', 'b1', 'Анна'), owned('d4', null, null)],
      staleOpportunities: [owned('d2', 'b1', 'Анна'), owned('d3', 'b2', 'Бойко')],
      ownerDeactivated: { items: [{ kind: 'property', id: 'p1', label: '#1', owner_id: 'gone', owner_name: 'Гошо' }], pendingTasks: 0 },
    });

  it('one row per member with open items, most first; deactivated labelled; "Без отговорник" last', () => {
    const { byBroker } = buildExceptionsView(fixture(), resolveRules([]), [], NOW);

    expect(byBroker).toEqual([
      { id: 'b1', name: 'Анна', deactivated: false, count: 2 },
      { id: 'b2', name: 'Бойко', deactivated: false, count: 2 },
      { id: 'gone', name: 'Гошо', deactivated: true, count: 1 },
      { id: 'none', name: null, deactivated: false, count: 2 },
    ]);
  });

  it('?broker= narrows the page, tiles and chips to exactly that member\'s rows (AC-8)', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [], NOW, { broker: 'b2' });

    expect(view.chips).toEqual({ all: 2, deal: 1, inquiry: 0, task: 1, property: 0 });
    expect(view.tiles.open).toBe(2);
    expect(view.data.staleOpportunities.map((d) => d.id)).toEqual(['d3']);
    expect(view.byBroker).toHaveLength(4);
  });

  it('"Без отговорник" counts unassigned inquiries and deals with no owner', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [], NOW, { broker: 'none' });

    expect(view.chips).toMatchObject({ all: 2, inquiry: 1, deal: 1 });
    expect(view.data.unassignedInquiries.map((i) => i.id)).toEqual(['i1']);
    expect(view.data.atRiskOpportunities.map((d) => d.id)).toEqual(['d4']);
  });

  it('an unknown ?broker shows all', () => {
    const view = buildExceptionsView(fixture(), resolveRules([]), [], NOW, { broker: 'nobody' });

    expect(view.chips.all).toBe(7);
    expect(view.broker).toBeNull();
  });

  it('the panel follows "Само моите"', () => {
    const { byBroker } = buildExceptionsView(fixture(), resolveRules([]), [], NOW, { mine: true, userId: 'b1' });

    expect(byBroker).toEqual([{ id: 'b1', name: 'Анна', deactivated: false, count: 2 }]);
  });

  it('leaves snoozed deals out of the counts', () => {
    const snooze: ActiveSnooze = {
      id: 's1', opportunityId: 'd2', ruleKey: 'deal_stale', snoozedBy: 'm', snoozedByName: 'M',
      snoozedUntil: '2026-12-04T22:00:00Z', reason: null, createdAt: '2026-11-28T09:00:00Z',
    };
    const { byBroker } = buildExceptionsView(fixture(), resolveRules([]), [snooze], NOW);

    expect(byBroker.find((b) => b.id === 'b1')?.count).toBe(1);
  });
});

describe('buildExceptionsView: the oldest tile ages a deal by its last change (review fix)', () => {
  it('an old deal that lost its next step yesterday is not the oldest item', () => {
    const NOW = new Date('2026-11-29T10:00:00Z');
    const view = buildExceptionsView(
      data({
        unassignedInquiries: [],
        overdueTasksByBroker: [{ broker_id: 'b1', broker_name: 'B1', overdue_count: 1, most_overdue_task: { id: 't', title: 'T', due_at: '2026-11-25T10:00:00Z' } }],
        atRiskOpportunities: [{ ...deal('old'), created_at: '2024-11-29T10:00:00Z', updated_at: '2026-11-28T10:00:00Z' }],
        staleOpportunities: [],
      }),
      resolveRules([]),
      [],
      NOW,
    );

    expect(view.tiles.oldest).toEqual({ kind: 'task', label: 'B1', days: 4 });
  });
});
