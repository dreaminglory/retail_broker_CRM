import { describe, expect, it } from 'vitest';
import { MAX_SNOOZE_DAYS, MAX_SNOOZE_WINDOW_MS, snoozeDateError, snoozePresets, snoozeSchema, snoozeUntil } from './validation';

const DEAL = '11111111-1111-4111-8111-111111111111';

describe('snoozeSchema (spec work-views rule 17)', () => {
  it('takes a deal rule, a date and an optional reason, trimmed', () => {
    expect(snoozeSchema.parse({ opportunityId: DEAL, ruleKey: 'deal_stale', date: '2026-12-01', reason: '  Waiting for the bank  ' })).toEqual({
      opportunityId: DEAL,
      ruleKey: 'deal_stale',
      date: '2026-12-01',
      reason: 'Waiting for the bank',
    });
    expect(snoozeSchema.parse({ opportunityId: DEAL, ruleKey: 'deal_no_next_action', date: '2026-12-01', reason: '   ' }).reason).toBeUndefined();
  });

  it('refuses a non-deal rule, a malformed date and a reason over 200 characters', () => {
    expect(snoozeSchema.safeParse({ opportunityId: DEAL, ruleKey: 'unassigned_inquiry', date: '2026-12-01' }).success).toBe(false);
    expect(snoozeSchema.safeParse({ opportunityId: DEAL, ruleKey: 'deal_stale', date: '1.12.2026' }).success).toBe(false);
    expect(snoozeSchema.safeParse({ opportunityId: DEAL, ruleKey: 'deal_stale', date: '2026-02-30' }).success).toBe(false);
    expect(snoozeSchema.safeParse({ opportunityId: DEAL, ruleKey: 'deal_stale', date: '2026-12-01', reason: 'x'.repeat(201) }).success).toBe(false);
    expect(snoozeSchema.safeParse({ opportunityId: DEAL, ruleKey: 'deal_stale', date: '2026-12-01', reason: 'x'.repeat(200) }).success).toBe(true);
  });
});

describe('snoozeDateError: tomorrow up to 31 days ahead, agency days', () => {
  const today = '2026-11-29';

  it('accepts tomorrow and day +31', () => {
    expect(MAX_SNOOZE_DAYS).toBe(31);
    expect(snoozeDateError('2026-11-30', today)).toBeNull();
    expect(snoozeDateError('2026-12-30', today)).toBeNull();
  });

  it('refuses today, the past and day +32', () => {
    expect(snoozeDateError('2026-11-29', today)).toBe('ExceptionsPage.snooze.errors.until');
    expect(snoozeDateError('2026-11-01', today)).toBe('ExceptionsPage.snooze.errors.until');
    expect(snoozeDateError('2026-12-31', today)).toBe('ExceptionsPage.snooze.errors.until');
  });
});

describe('snoozeUntil: the agency midnight that starts the chosen date', () => {
  it('in Sofia winter time (UTC+2)', () => {
    expect(snoozeUntil('2026-12-04', 'Europe/Sofia')).toBe('2026-12-03T22:00:00.000Z');
  });

  it('in Sofia summer time (UTC+3), across the March change', () => {
    expect(snoozeUntil('2027-03-29', 'Europe/Sofia')).toBe('2027-03-28T21:00:00.000Z');
  });
});

describe('snoozePresets: Утре · След 3 дни · Следващия понеделник (rule 17)', () => {
  it('from a Sunday', () => {
    expect(snoozePresets('2026-11-29')).toEqual({ tomorrow: '2026-11-30', inThreeDays: '2026-12-02', nextMonday: '2026-11-30', min: '2026-11-30', max: '2026-12-30' });
  });

  it('from a Monday, next Monday is a week on', () => {
    expect(snoozePresets('2026-11-30').nextMonday).toBe('2026-12-07');
  });

  it('every preset is a date the action accepts', () => {
    for (const today of ['2026-11-27', '2026-11-28', '2026-12-31', '2027-02-26']) {
      const p = snoozePresets(today);
      for (const date of [p.tomorrow, p.inThreeDays, p.nextMonday, p.min, p.max]) expect(snoozeDateError(date, today)).toBeNull();
    }
  });
});

describe('the latest date fits the database window across the October change (review finding 1)', () => {
  it('day +31 from 00:10 on 1 Oct is 31 days and 50 minutes away, within MAX_SNOOZE_WINDOW_MS', () => {
    // 2027-10-01 00:10 in Sofia (UTC+3); clocks go back on Sunday 2027-10-31.
    const now = new Date('2027-09-30T21:10:00Z');
    const { max } = snoozePresets('2027-10-01');
    const ahead = new Date(snoozeUntil(max, 'Europe/Sofia')).getTime() - now.getTime();

    expect(ahead).toBe(31 * 86_400_000 + 50 * 60_000);
    expect(ahead).toBeLessThanOrEqual(MAX_SNOOZE_WINDOW_MS);
    expect(MAX_SNOOZE_WINDOW_MS).toBe(31 * 86_400_000 + 3_600_000);
  });
});
