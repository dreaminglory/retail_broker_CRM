import { describe, expect, it } from 'vitest';
import { RULE_DEFINITIONS, RULE_KEYS, resolveRules, type ExceptionRuleRow } from './rules';

const row = (patch: Partial<ExceptionRuleRow> & { rule_key: string }): ExceptionRuleRow => ({
  enabled: true,
  threshold: 0,
  severity: 'attention',
  updated_by: 'u1',
  updated_at: '2026-11-29T09:14:00Z',
  ...patch,
});

describe('rule defaults (AD-070)', () => {
  it('has the seven rules in the settings order', () => {
    expect(RULE_KEYS).toEqual([
      'unassigned_inquiry', 'deal_no_next_action', 'deal_stale', 'overdue_tasks', 'owner_deactivated',
      'mandate_expiring', 'deposit_no_contract',
    ]);
  });

  it('defaults "Expiring exclusive mandate" to 14 days, 1-60, attention (FR-MGR-09)', () => {
    expect(RULE_DEFINITIONS.mandate_expiring).toMatchObject({ unit: 'days', defaultThreshold: 14, min: 1, max: 60, defaultSeverity: 'attention', canDisable: true });
  });

  it('defaults "Deposit without contract" to 7 days, 1-60, critical (FR-MGR-10)', () => {
    expect(RULE_DEFINITIONS.deposit_no_contract).toMatchObject({ unit: 'days', defaultThreshold: 7, min: 1, max: 60, defaultSeverity: 'critical', canDisable: true });
  });

  it('defaults "Unassigned inquiry" to 15 minutes, critical (founder decision 2)', () => {
    expect(RULE_DEFINITIONS.unassigned_inquiry).toMatchObject({ unit: 'minutes', defaultThreshold: 15, min: 0, max: 1440, defaultSeverity: 'critical' });
  });

  it('defaults both snoozable deal rules to attention, as the snooze RPC assumes (AD-071)', () => {
    expect(RULE_DEFINITIONS.deal_no_next_action.defaultSeverity).toBe('attention');
    expect(RULE_DEFINITIONS.deal_stale.defaultSeverity).toBe('attention');
  });

  it('keeps the stale and overdue defaults as Exceptions had them', () => {
    expect(RULE_DEFINITIONS.deal_stale).toMatchObject({ unit: 'days', defaultThreshold: 7, min: 1, max: 90 });
    expect(RULE_DEFINITIONS.overdue_tasks).toMatchObject({ unit: 'days', defaultThreshold: 0, min: 0, max: 30 });
  });
});

describe('resolveRules', () => {
  it('gives every rule its default when nothing is saved', () => {
    const rules = resolveRules([]);
    for (const key of RULE_KEYS) {
      expect(rules[key]).toEqual({
        key,
        enabled: true,
        threshold: RULE_DEFINITIONS[key].defaultThreshold,
        severity: RULE_DEFINITIONS[key].defaultSeverity,
        updatedBy: null,
        updatedAt: null,
      });
    }
  });

  it('takes a saved row over the default and leaves the other rules alone', () => {
    const rules = resolveRules([row({ rule_key: 'deal_stale', threshold: 3, severity: 'info', enabled: false })]);
    expect(rules.deal_stale).toMatchObject({ enabled: false, threshold: 3, severity: 'info', updatedBy: 'u1' });
    expect(rules.unassigned_inquiry.threshold).toBe(15);
  });

  it('falls back to the default for an out-of-range threshold or an unknown severity', () => {
    const rules = resolveRules([
      row({ rule_key: 'unassigned_inquiry', threshold: 1441 }),
      row({ rule_key: 'deal_stale', threshold: 0, severity: 'urgent' }),
      row({ rule_key: 'overdue_tasks', threshold: 2.5 }),
    ]);
    expect(rules.unassigned_inquiry.threshold).toBe(15);
    expect(rules.deal_stale).toMatchObject({ threshold: 7, severity: 'attention' });
    expect(rules.overdue_tasks.threshold).toBe(0);
  });

  it('accepts the range ends', () => {
    expect(resolveRules([row({ rule_key: 'unassigned_inquiry', threshold: 0 })]).unassigned_inquiry.threshold).toBe(0);
    expect(resolveRules([row({ rule_key: 'unassigned_inquiry', threshold: 1440 })]).unassigned_inquiry.threshold).toBe(1440);
  });

  it('keeps "Owner deactivated" on whatever is saved, and ignores unknown keys', () => {
    const rules = resolveRules([row({ rule_key: 'owner_deactivated', enabled: false }), row({ rule_key: 'deposit_without_contract' })]);
    expect(rules.owner_deactivated.enabled).toBe(true);
    expect(Object.keys(rules)).toEqual([...RULE_KEYS]);
  });
});
