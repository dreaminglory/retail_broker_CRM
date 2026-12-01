import { describe, expect, it } from 'vitest';
import type { DepositWithoutContract, ExceptionData, ExpiringMandate } from './repository';
import { exceptionWindows } from './repository';
import { resolveRules, type ExceptionRuleRow } from './rules';
import { buildExceptionsView } from './view';

// property-deals Task 13 (FR-MGR-09, FR-MGR-10): "Изтичащ ексклузивен договор" and "Капаро без договор".

const NOW = new Date('2026-12-01T08:00:00Z'); // 10:00 in Sofia

const saved = (patch: Partial<ExceptionRuleRow> & { rule_key: string }): ExceptionRuleRow => ({
  enabled: true,
  threshold: 0,
  severity: 'attention',
  updated_by: 'u1',
  updated_at: '2026-11-29T09:14:00Z',
  ...patch,
});

const mandate = (id: string, owner: string | null = 'b1'): ExpiringMandate => ({
  id,
  property_id: `p-${id}`,
  property_code: '1042',
  expires_on: '2026-12-11',
  assigned_to: owner,
  assigned_to_name: owner ? owner.toUpperCase() : null,
});

const deposit = (id: string, owner: string | null = 'b2'): DepositWithoutContract => ({
  offer_id: `o-${id}`,
  opportunity_id: id,
  title: `Deal ${id}`,
  deposit_amount: 5000,
  deposit_paid_on: '2026-11-23',
  assigned_to: owner,
  assigned_to_name: owner ? owner.toUpperCase() : null,
});

const data = (patch: Partial<ExceptionData> = {}): ExceptionData => ({
  unassignedInquiries: [],
  overdueTasksByBroker: [],
  atRiskOpportunities: [],
  staleOpportunities: [],
  workloadDistribution: [],
  ownerDeactivated: null,
  expiringMandates: [],
  depositsWithoutContract: [],
  ...patch,
});

describe('exceptionWindows: the two rules count agency days', () => {
  it('lists mandates expiring up to today + N and deposits paid on or before today - N', () => {
    const windows = exceptionWindows(resolveRules([]), 'Europe/Sofia', NOW);
    expect(windows.mandatesExpiringOnOrBefore).toBe('2026-12-15');
    expect(windows.depositsPaidOnOrBefore).toBe('2026-11-24');
  });

  it('uses the agency date, not UTC, just after midnight in Sofia', () => {
    const windows = exceptionWindows(resolveRules([]), 'Europe/Sofia', new Date('2026-11-30T22:30:00Z'));
    expect(windows.mandatesExpiringOnOrBefore).toBe('2026-12-15');
  });

  it('is null for a rule that is off, so its query is skipped', () => {
    const windows = exceptionWindows(
      resolveRules([
        saved({ rule_key: 'mandate_expiring', enabled: false, threshold: 14 }),
        saved({ rule_key: 'deposit_no_contract', enabled: false, threshold: 7 }),
      ]),
      'Europe/Sofia',
      NOW,
    );
    expect(windows.mandatesExpiringOnOrBefore).toBeNull();
    expect(windows.depositsPaidOnOrBefore).toBeNull();
  });
});

describe('buildExceptionsView: the property-deal rules', () => {
  it('shows "Капаро без договор" as critical and "Изтичащ ексклузивен договор" as attention by default', () => {
    const view = buildExceptionsView(data({ expiringMandates: [mandate('m1')], depositsWithoutContract: [deposit('d1')] }), resolveRules([]), [], NOW);
    const byRule = Object.fromEntries(view.sections.map((s) => [s.rule, s]));

    expect(byRule.deposit_no_contract).toMatchObject({ severity: 'critical', count: 1, threshold: 7, unit: 'days' });
    expect(byRule.mandate_expiring).toMatchObject({ severity: 'attention', count: 1, threshold: 14, unit: 'days' });
    expect(view.sections.slice(0, 2).map((s) => s.rule)).toEqual(['unassigned_inquiry', 'deposit_no_contract']);
    expect(view.tiles.critical).toBe(1);
  });

  it('drops a rule that is off (AC-8)', () => {
    const view = buildExceptionsView(
      data({ expiringMandates: [mandate('m1')] }),
      resolveRules([saved({ rule_key: 'mandate_expiring', enabled: false, threshold: 14 })]),
      [],
      NOW,
    );
    expect(view.sections.map((s) => s.rule)).not.toContain('mandate_expiring');
  });

  it('counts a mandate as a property row and a deposit as a deal row in the chips', () => {
    const view = buildExceptionsView(data({ expiringMandates: [mandate('m1')], depositsWithoutContract: [deposit('d1')] }), resolveRules([]), [], NOW);
    expect(view.chips).toMatchObject({ all: 2, property: 1, deal: 1 });
  });

  it('?kind=property keeps the mandate section only', () => {
    const view = buildExceptionsView(
      data({ expiringMandates: [mandate('m1')], depositsWithoutContract: [deposit('d1')] }),
      resolveRules([]),
      [],
      NOW,
      { kind: 'property' },
    );
    expect(view.sections.map((s) => s.rule)).toEqual(['mandate_expiring']);
    expect(view.data.depositsWithoutContract).toEqual([]);
  });

  it('attributes a mandate to the property\'s broker and a deposit to the deal\'s owner (by-broker, "Само моите")', () => {
    const input = data({ expiringMandates: [mandate('m1', 'b1')], depositsWithoutContract: [deposit('d1', 'b2'), deposit('d2', null)] });
    const view = buildExceptionsView(input, resolveRules([]), [], NOW);
    expect(view.byBroker.map((b) => [b.id, b.count])).toEqual([
      ['b1', 1],
      ['b2', 1],
      ['none', 1],
    ]);

    const mine = buildExceptionsView(input, resolveRules([]), [], NOW, { mine: true, userId: 'b2' });
    expect(mine.data.expiringMandates).toEqual([]);
    expect(mine.data.depositsWithoutContract.map((d) => d.opportunity_id)).toEqual(['d1']);
  });

  it('ages a deposit from its paid date in the oldest tile', () => {
    const view = buildExceptionsView(data({ depositsWithoutContract: [deposit('d1')] }), resolveRules([]), [], NOW);
    expect(view.tiles.oldest).toMatchObject({ kind: 'deal', label: 'Deal d1', days: 8 });
  });

  it('is never snoozable, even at attention (X2)', () => {
    const view = buildExceptionsView(
      data({ depositsWithoutContract: [deposit('d1')] }),
      resolveRules([saved({ rule_key: 'deposit_no_contract', threshold: 7, severity: 'attention' })]),
      [{ id: 's1', opportunityId: 'd1', ruleKey: 'deal_stale', snoozedBy: 'u1', snoozedByName: 'U1', snoozedUntil: '2026-12-05T00:00:00Z', reason: null, createdAt: '2026-12-01T07:00:00Z' }],
      NOW,
    );
    const section = view.sections.find((s) => s.rule === 'deposit_no_contract')!;
    expect(section).toMatchObject({ count: 1, snoozed: [] });
  });
});
