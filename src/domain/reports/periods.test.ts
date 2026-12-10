import { describe, expect, it } from 'vitest';
import { agencyDateKey } from '@/lib/time/agency-day';
import { comparisonSpan, delta, periodSpan } from './periods';

describe('periodSpan', () => {
  it('week runs Monday to today', () => {
    expect(periodSpan('week', '2026-11-25')).toEqual({ from: '2026-11-23', to: '2026-11-25' }); // Wed
    expect(periodSpan('week', '2026-11-23')).toEqual({ from: '2026-11-23', to: '2026-11-23' }); // Mon
    expect(periodSpan('week', '2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' }); // Sun
  });

  it('week crosses a month and a year', () => {
    expect(periodSpan('week', '2027-01-01')).toEqual({ from: '2026-12-28', to: '2027-01-01' });
  });

  it('month, quarter and year run from their first day', () => {
    expect(periodSpan('month', '2026-11-23')).toEqual({ from: '2026-11-01', to: '2026-11-23' });
    expect(periodSpan('quarter', '2026-11-23')).toEqual({ from: '2026-10-01', to: '2026-11-23' });
    expect(periodSpan('year', '2026-11-23')).toEqual({ from: '2026-01-01', to: '2026-11-23' });
  });

  it('quarter edges', () => {
    expect(periodSpan('quarter', '2026-01-01')).toEqual({ from: '2026-01-01', to: '2026-01-01' });
    expect(periodSpan('quarter', '2026-03-31')).toEqual({ from: '2026-01-01', to: '2026-03-31' });
    expect(periodSpan('quarter', '2026-04-01')).toEqual({ from: '2026-04-01', to: '2026-04-01' });
    expect(periodSpan('quarter', '2026-12-31')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
  });

  it('year edges', () => {
    expect(periodSpan('year', '2026-01-01')).toEqual({ from: '2026-01-01', to: '2026-01-01' });
    expect(periodSpan('year', '2026-12-31')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('29 Feb is a normal day of a leap-year month', () => {
    expect(periodSpan('month', '2028-02-29')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('a DST Sunday (Sofia, 2026-03-29) is the last day of its week', () => {
    // 01:30 UTC is 04:30 in Sofia, just after the clocks jumped forward on Sunday 29 March.
    const today = agencyDateKey('Europe/Sofia', new Date('2026-03-29T01:30:00Z'));
    expect(today).toBe('2026-03-29');
    expect(periodSpan('week', today)).toEqual({ from: '2026-03-23', to: '2026-03-29' });
    expect(comparisonSpan('week', periodSpan('week', today))).toEqual({ from: '2026-03-16', to: '2026-03-22' });
  });
});

describe('comparisonSpan', () => {
  it('31 Dec compares 1-31 Dec with 1-30 Nov (clamped)', () => {
    const span = periodSpan('month', '2026-12-31');
    expect(comparisonSpan('month', span)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('a mid-month day compares the same number of days', () => {
    expect(comparisonSpan('month', periodSpan('month', '2026-11-23'))).toEqual({
      from: '2026-10-01',
      to: '2026-10-23',
    });
  });

  it('a Monday compares one day with one day', () => {
    expect(comparisonSpan('week', periodSpan('week', '2026-11-23'))).toEqual({
      from: '2026-11-16',
      to: '2026-11-16',
    });
  });

  it('a full week compares with the full previous week', () => {
    expect(comparisonSpan('week', periodSpan('week', '2026-11-29'))).toEqual({
      from: '2026-11-16',
      to: '2026-11-22',
    });
  });

  it('March 31 clamps to the end of February; leap year keeps 29 Feb', () => {
    expect(comparisonSpan('month', periodSpan('month', '2027-03-31'))).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(comparisonSpan('month', periodSpan('month', '2028-03-31'))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(comparisonSpan('month', periodSpan('month', '2028-02-29'))).toEqual({ from: '2028-01-01', to: '2028-01-29' });
  });

  it('quarter compares with the previous quarter, across the year edge', () => {
    expect(comparisonSpan('quarter', periodSpan('quarter', '2026-11-23'))).toEqual({
      from: '2026-07-01',
      to: '2026-08-23',
    });
    expect(comparisonSpan('quarter', periodSpan('quarter', '2026-01-15'))).toEqual({
      from: '2025-10-01',
      to: '2025-10-15',
    });
    // 31 Dec: 92 days in Q4 vs 92 days in Q3 (Jul-Sep): clamped to Sep 30
    expect(comparisonSpan('quarter', periodSpan('quarter', '2026-12-31'))).toEqual({
      from: '2026-07-01',
      to: '2026-09-30',
    });
  });

  it('year compares with the previous year', () => {
    expect(comparisonSpan('year', periodSpan('year', '2026-11-23'))).toEqual({
      from: '2025-01-01',
      to: '2025-11-23',
    });
    // 29 Feb 2028 is day 60 of its year; day 60 of 2027 is 1 March
    expect(comparisonSpan('year', periodSpan('year', '2028-02-29'))).toEqual({
      from: '2027-01-01',
      to: '2027-03-01',
    });
  });
});

describe('delta', () => {
  it('shows a percentage up with a good tone', () => {
    expect(delta(15, 10, {})).toEqual({ kind: 'percent', direction: 'up', value: 50, tone: 'good' });
  });

  it('shows a percentage down with a bad tone', () => {
    expect(delta(80, 100, {})).toEqual({ kind: 'percent', direction: 'down', value: -20, tone: 'bad' });
  });

  it('is "—" when the previous value is 0', () => {
    expect(delta(5, 0, {})).toEqual({ kind: 'none' });
    expect(delta(0, 0, {})).toEqual({ kind: 'none' });
  });

  it('is "—" when either side has no data', () => {
    expect(delta(null, 5, {})).toEqual({ kind: 'none' });
    expect(delta(5, null, {})).toEqual({ kind: 'none' });
  });

  it('inverts the tone when lower is better (speed)', () => {
    expect(delta(30, 60, { lowerIsBetter: true })).toEqual({ kind: 'percent', direction: 'down', value: -50, tone: 'good' });
    expect(delta(90, 60, { lowerIsBetter: true })).toEqual({ kind: 'percent', direction: 'up', value: 50, tone: 'bad' });
  });

  it('shows the difference for counts under 10', () => {
    expect(delta(7, 4, { count: true })).toEqual({ kind: 'difference', direction: 'up', value: 3, tone: 'good' });
    expect(delta(2, 5, { count: true })).toEqual({ kind: 'difference', direction: 'down', value: -3, tone: 'bad' });
  });

  it('shows a percentage for counts of 10 or more', () => {
    expect(delta(15, 10, { count: true })).toEqual({ kind: 'percent', direction: 'up', value: 50, tone: 'good' });
  });

  it('is flat and neutral when nothing changed', () => {
    expect(delta(10, 10, {})).toEqual({ kind: 'percent', direction: 'flat', value: 0, tone: 'neutral' });
    expect(delta(4, 4, { count: true })).toEqual({ kind: 'difference', direction: 'flat', value: 0, tone: 'neutral' });
  });

  it('rounds the percentage to a whole number', () => {
    expect(delta(11, 30, {})).toEqual({ kind: 'percent', direction: 'down', value: -63, tone: 'bad' });
  });
});
