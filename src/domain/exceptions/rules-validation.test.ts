import { describe, expect, it } from 'vitest';
import { RULE_KEYS } from './rules';
import { exceptionRulesSchema } from './validation';

/** The seven rules at their defaults, as the form sends them. */
const defaults = () => [
  { key: 'unassigned_inquiry', enabled: true, threshold: 15, severity: 'critical' },
  { key: 'deal_no_next_action', enabled: true, threshold: 0, severity: 'attention' },
  { key: 'deal_stale', enabled: true, threshold: 7, severity: 'attention' },
  { key: 'overdue_tasks', enabled: true, threshold: 0, severity: 'attention' },
  { key: 'owner_deactivated', enabled: true, threshold: 0, severity: 'critical' },
  { key: 'mandate_expiring', enabled: true, threshold: 14, severity: 'attention' },
  { key: 'deposit_no_contract', enabled: true, threshold: 7, severity: 'critical' },
];

const withRule = (key: string, patch: Record<string, unknown>) => defaults().map((r) => (r.key === key ? { ...r, ...patch } : r));

describe('exceptionRulesSchema (spec rule 19, AD-070)', () => {
  it('takes the seven rules, in the table\'s order', () => {
    expect(exceptionRulesSchema.parse(defaults()).map((r) => r.key)).toEqual([...RULE_KEYS]);
  });

  it('takes "Stale deal" = 3 and "Deal without next step" off', () => {
    const rules = defaults().map((r) =>
      r.key === 'deal_stale' ? { ...r, threshold: 3 } : r.key === 'deal_no_next_action' ? { ...r, enabled: false } : r,
    );
    expect(exceptionRulesSchema.safeParse(rules).success).toBe(true);
  });

  it.each([
    ['mandate_expiring', 0],
    ['mandate_expiring', 61],
    ['deposit_no_contract', 0],
    ['deposit_no_contract', 61],
    ['unassigned_inquiry', -1],
    ['unassigned_inquiry', 1441],
    ['deal_stale', 0],
    ['deal_stale', 91],
    ['overdue_tasks', 31],
    ['deal_no_next_action', 1],
    ['owner_deactivated', 1],
    ['deal_stale', 2.5],
  ])('refuses %s = %s (out of its range)', (key, threshold) => {
    const result = exceptionRulesSchema.safeParse(withRule(key, { threshold }));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe('SettingsRules.errors.threshold');
  });

  it('accepts each range\'s ends', () => {
    for (const [key, threshold] of [['unassigned_inquiry', 0], ['unassigned_inquiry', 1440], ['deal_stale', 1], ['deal_stale', 90], ['overdue_tasks', 30]] as const) {
      expect(exceptionRulesSchema.safeParse(withRule(key, { threshold })).success, `${key}=${threshold}`).toBe(true);
    }
  });

  it('refuses "Owner deactivated" switched off', () => {
    const result = exceptionRulesSchema.safeParse(withRule('owner_deactivated', { enabled: false }));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe('SettingsRules.errors.alwaysOn');
  });

  it('refuses an unknown severity, an unknown rule, a missing or a repeated rule', () => {
    expect(exceptionRulesSchema.safeParse(withRule('deal_stale', { severity: 'urgent' })).success).toBe(false);
    expect(exceptionRulesSchema.safeParse([...defaults().slice(0, 4), { ...defaults()[4], key: 'portal_price' }]).success).toBe(false);
    expect(exceptionRulesSchema.safeParse(defaults().slice(0, 4)).success).toBe(false);
    expect(exceptionRulesSchema.safeParse([...defaults().slice(0, 4), defaults()[0]]).success).toBe(false);
  });
});
