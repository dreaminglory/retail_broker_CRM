import { describe, expect, it } from 'vitest';
import { buildWeeklyReport, isWeeklyReportTime, reportedWeek, topExceptionRules, type WeeklyReportData } from './weekly-report';

const kpis = (over: Partial<WeeklyReportData['current']> = {}): WeeklyReportData['current'] => ({
  won_count: 0,
  won_value: 0,
  won_without_value: 0,
  new_inquiries: 0,
  viewings_done: 0,
  median_speed_seconds: null,
  uncontacted: 0,
  ...over,
});

describe('isWeeklyReportTime', () => {
  it('is Monday 08:xx agency time only', () => {
    // 2026-11-30 is a Monday. Sofia is UTC+2 in winter.
    expect(isWeeklyReportTime('Europe/Sofia', new Date('2026-11-30T06:05:00Z'))).toBe(true);
    expect(isWeeklyReportTime('Europe/Sofia', new Date('2026-11-30T07:05:00Z'))).toBe(false);
    expect(isWeeklyReportTime('Europe/Sofia', new Date('2026-12-01T06:05:00Z'))).toBe(false);
    expect(isWeeklyReportTime('Europe/Sofia', new Date('2026-11-29T06:05:00Z'))).toBe(false);
  });

  it('follows the agency timezone', () => {
    // 06:05 UTC on Monday is 08:05 in Sofia but 06:05 in London.
    expect(isWeeklyReportTime('Europe/London', new Date('2026-11-30T06:05:00Z'))).toBe(false);
    expect(isWeeklyReportTime('Europe/London', new Date('2026-11-30T08:05:00Z'))).toBe(true);
  });
});

describe('reportedWeek', () => {
  it('is last Monday to Sunday and the week before, keyed by the reported Monday', () => {
    expect(reportedWeek('2026-11-30')).toEqual({
      from: '2026-11-23',
      to: '2026-11-29',
      prevFrom: '2026-11-16',
      prevTo: '2026-11-22',
      periodKey: '2026-11-23',
    });
  });

  it('crosses a year', () => {
    expect(reportedWeek('2027-01-04')).toEqual({
      from: '2026-12-28',
      to: '2027-01-03',
      prevFrom: '2026-12-21',
      prevTo: '2026-12-27',
      periodKey: '2026-12-28',
    });
  });

  it('on any day of a week reports the week before it', () => {
    expect(reportedWeek('2026-12-02').from).toBe('2026-11-23');
  });
});

describe('topExceptionRules', () => {
  it('keeps the three rules with most items, most first, and drops empty ones', () => {
    const sections = [
      { rule: 'deal_stale', count: 4 },
      { rule: 'unassigned_inquiry', count: 9 },
      { rule: 'overdue_tasks', count: 0 },
      { rule: 'deal_no_next_action', count: 4 },
      { rule: 'mandate_expiring', count: 1 },
    ] as const;
    expect(topExceptionRules(sections)).toEqual([
      { rule: 'unassigned_inquiry', count: 9 },
      { rule: 'deal_stale', count: 4 },
      { rule: 'deal_no_next_action', count: 4 },
    ]);
    expect(topExceptionRules([{ rule: 'deal_stale', count: 0 }])).toEqual([]);
  });
});

describe('buildWeeklyReport', () => {
  const data: WeeklyReportData = {
    current: kpis({ won_count: 3, won_value: 300000, new_inquiries: 20, viewings_done: 8, median_speed_seconds: 1200 }),
    previous: kpis({ won_count: 1, won_value: 0, new_inquiries: 25, viewings_done: 8, median_speed_seconds: 600 }),
    members: [
      { member_id: 'a', display_name: 'Ana', won_count: 2, won_value: 200000, viewings_done: 5, overdue: 1 },
      { member_id: 'b', display_name: 'Boris', won_count: 1, won_value: 100000, viewings_done: 3, overdue: 0 },
    ],
  };

  it('compares each figure with the week before', () => {
    const report = buildWeeklyReport(data, { open: 12, topRules: [{ rule: 'unassigned_inquiry', count: 9 }] });
    expect(report.figures.won).toMatchObject({ value: 3, delta: { kind: 'difference', value: 2, tone: 'good' } });
    expect(report.figures.wonValue).toMatchObject({ value: 300000, delta: { kind: 'none' } });
    expect(report.figures.newInquiries.delta).toMatchObject({ kind: 'percent', value: -20, tone: 'bad' });
    expect(report.figures.viewings.delta).toMatchObject({ kind: 'difference', value: 0, direction: 'flat' });
    // Slower is worse.
    expect(report.figures.speed).toMatchObject({ value: 1200, delta: { kind: 'percent', value: 100, tone: 'bad' } });
    expect(report.exceptions).toEqual({ open: 12, topRules: [{ rule: 'unassigned_inquiry', count: 9 }] });
    expect(report.members).toEqual(data.members);
  });

  it('sends an empty week with zeros (A5)', () => {
    const report = buildWeeklyReport({ current: kpis(), previous: kpis(), members: [] }, { open: 0, topRules: [] });
    expect(report.figures.won.value).toBe(0);
    expect(report.figures.speed).toEqual({ value: null, delta: { kind: 'none' } });
    expect(report.members).toEqual([]);
  });
});
