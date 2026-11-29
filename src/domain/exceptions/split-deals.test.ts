import { describe, expect, it } from 'vitest';
import { resolveRules, type ExceptionRuleRow } from './rules';
import { exceptionWindows, splitDealsByRules } from './repository';

const saved = (patch: Partial<ExceptionRuleRow> & { rule_key: string }): ExceptionRuleRow => ({
  enabled: true,
  threshold: 0,
  severity: 'attention',
  updated_by: 'u1',
  updated_at: '2026-11-29T09:14:00Z',
  ...patch,
});

// 2026-11-29 12:00 in Sofia (UTC+2).
const NOW = new Date('2026-11-29T10:00:00Z');
const TZ = 'Europe/Sofia';
const deal = (id: string, updated_at: string) => ({ id, updated_at });
const fourDaysAgo = deal('four', '2026-11-25T10:00:00Z');
const tenDaysAgo = deal('ten', '2026-11-19T10:00:00Z');
const today = deal('today', '2026-11-29T08:00:00Z');

describe('exceptionWindows: thresholds as time bounds (plan answer 1)', () => {
  it('with the defaults: inquiries unassigned over 15 minutes, tasks past due, stale from 7 agency days', () => {
    const w = exceptionWindows(resolveRules([]), TZ, NOW);

    expect(w.inquiriesReceivedBefore).toBe('2026-11-29T09:45:00.000Z');
    expect(w.tasksDueBefore).toBe('2026-11-29T10:00:00.000Z');
    // Midnight in Sofia seven days back.
    expect(w.staleBefore).toBe('2026-11-21T22:00:00.000Z');
  });

  it('follows saved thresholds, and is null for a rule that is off', () => {
    const w = exceptionWindows(
      resolveRules([
        saved({ rule_key: 'unassigned_inquiry', threshold: 60 }),
        saved({ rule_key: 'overdue_tasks', threshold: 2 }),
        saved({ rule_key: 'deal_stale', enabled: false, threshold: 7 }),
      ]),
      TZ,
      NOW,
    );

    expect(w.inquiriesReceivedBefore).toBe('2026-11-29T09:00:00.000Z');
    expect(w.tasksDueBefore).toBe('2026-11-27T10:00:00.000Z');
    expect(w.staleBefore).toBeNull();
  });

  it('a 0-minute inquiry threshold shows every unassigned inquiry at once', () => {
    const w = exceptionWindows(resolveRules([saved({ rule_key: 'unassigned_inquiry', threshold: 0 })]), TZ, NOW);
    expect(w.inquiriesReceivedBefore).toBe(NOW.toISOString());
  });

  it('skips a disabled inquiry or task rule', () => {
    const w = exceptionWindows(
      resolveRules([saved({ rule_key: 'unassigned_inquiry', enabled: false, threshold: 15 }), saved({ rule_key: 'overdue_tasks', enabled: false })]),
      TZ,
      NOW,
    );
    expect(w.inquiriesReceivedBefore).toBeNull();
    expect(w.tasksDueBefore).toBeNull();
  });
});

describe('splitDealsByRules: "Deal without next step" and "Stale deal" (spec rule table)', () => {
  const deals = [fourDaysAgo, tenDaysAgo, today];

  it('with the defaults, splits at 7 days', () => {
    const { atRisk, stale } = splitDealsByRules(deals, resolveRules([]), TZ, NOW);
    expect(atRisk.map((d) => d.id)).toEqual(['four', 'today']);
    expect(stale.map((d) => d.id)).toEqual(['ten']);
  });

  it('a stale threshold of 3 moves a 4-day-old deal to Stale (AC-6)', () => {
    const { atRisk, stale } = splitDealsByRules(deals, resolveRules([saved({ rule_key: 'deal_stale', threshold: 3 })]), TZ, NOW);
    expect(atRisk.map((d) => d.id)).toEqual(['today']);
    expect(stale.map((d) => d.id)).toEqual(['four', 'ten']);
  });

  it('with "Stale deal" off, every such deal is under "Deal without next step"', () => {
    const { atRisk, stale } = splitDealsByRules(deals, resolveRules([saved({ rule_key: 'deal_stale', enabled: false, threshold: 7 })]), TZ, NOW);
    expect(atRisk.map((d) => d.id)).toEqual(['four', 'ten', 'today']);
    expect(stale).toEqual([]);
  });

  it('with "Deal without next step" off, only the stale ones show', () => {
    const { atRisk, stale } = splitDealsByRules(deals, resolveRules([saved({ rule_key: 'deal_no_next_action', enabled: false })]), TZ, NOW);
    expect(atRisk).toEqual([]);
    expect(stale.map((d) => d.id)).toEqual(['ten']);
  });

  it('with both off, none show', () => {
    const rules = resolveRules([saved({ rule_key: 'deal_no_next_action', enabled: false }), saved({ rule_key: 'deal_stale', enabled: false, threshold: 7 })]);
    expect(splitDealsByRules(deals, rules, TZ, NOW)).toEqual({ atRisk: [], stale: [] });
  });
});
