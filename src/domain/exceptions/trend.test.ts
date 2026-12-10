import { describe, expect, it } from 'vitest';
import { buildTrend, type SnapshotDayRow } from './trend';

// 2026-12-10 is a Thursday: its week is Mon 2026-12-07 to Sun 2026-12-13.
const TODAY = '2026-12-10';

const row = (day: string, broker_id: string | null, open_count: number, critical_count = 0): SnapshotDayRow => ({
  day, broker_id, open_count, critical_count,
});

/** A snapshot day with a no-owner row, as the cron always writes one. */
const days = (list: string[], open = 0) => list.map((day) => row(day, null, open));

describe('buildTrend', () => {
  it('returns twelve Monday-start weeks ending with the current one', () => {
    const { weeks } = buildTrend([], TODAY, {});
    expect(weeks).toHaveLength(12);
    expect(weeks[11].start).toBe('2026-12-07');
    expect(weeks[0].start).toBe('2026-09-21');
    expect(weeks.every((w) => w.average === null && w.critical === null && w.days === 0)).toBe(true);
  });

  it('averages the open items per snapshot day of the week, critical the same way', () => {
    const rows = [
      row('2026-12-07', null, 2, 1), row('2026-12-07', 'a', 4, 2),   // day 1: 6 open, 3 critical
      row('2026-12-08', null, 0), row('2026-12-08', 'a', 3, 1),      // day 2: 3 open, 1 critical
    ];
    const week = buildTrend(rows, TODAY, {}).weeks[11];
    expect(week.days).toBe(2);
    expect(week.average).toBe(4.5);
    expect(week.critical).toBe(2);
  });

  it('counts a snapshot day with nothing open as zero, not as missing', () => {
    const rows = [row('2026-12-07', null, 6), row('2026-12-08', null, 0)];
    expect(buildTrend(rows, TODAY, {}).weeks[11].average).toBe(3);
  });

  it('leaves a week without snapshot days empty, and puts days into their Mon-Sun week', () => {
    const rows = [row('2026-11-29', null, 5), row('2026-11-30', null, 7)]; // Sunday, then Monday
    const { weeks } = buildTrend(rows, TODAY, {});
    expect(weeks[9]).toMatchObject({ start: '2026-11-23', days: 1, average: 5 });
    expect(weeks[10]).toMatchObject({ start: '2026-11-30', days: 1, average: 7 });
    expect(weeks[8].average).toBeNull();
  });

  it('ignores days outside the twelve weeks and in the future', () => {
    const rows = [row('2026-09-20', null, 9), row('2026-12-14', null, 9), row('2026-12-07', null, 1)];
    const trend = buildTrend(rows, TODAY, {});
    expect(trend.weeks.filter((w) => w.average !== null)).toHaveLength(1);
    expect(trend.dayCount).toBe(1);
  });

  it('filters to a member, still dividing by every snapshot day', () => {
    const rows = [
      row('2026-12-07', null, 1), row('2026-12-07', 'a', 4, 4),
      row('2026-12-08', null, 1),                                    // a has no row: zero that day
    ];
    const week = buildTrend(rows, TODAY, { broker: 'a' }).weeks[11];
    expect(week.days).toBe(2);
    expect(week.average).toBe(2);
    expect(week.critical).toBe(2);
  });

  it('filters "none" to the no-owner rows', () => {
    const rows = [row('2026-12-07', null, 3), row('2026-12-07', 'a', 4), row('2026-12-08', null, 1)];
    expect(buildTrend(rows, TODAY, { broker: 'none' }).weeks[11].average).toBe(2);
  });

  it('has not filled in until seven distinct snapshot days, and says from when', () => {
    const six = buildTrend(days(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']), TODAY, {});
    expect(six.dayCount).toBe(6);
    expect(six.filled).toBe(false);
    expect(six.fillsFrom).toBe('2026-12-08');
    const seven = buildTrend(days(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']), TODAY, {});
    expect(seven.filled).toBe(true);
  });

  it('counts a day once however many rows it has', () => {
    const rows = [row('2026-12-07', null, 1), row('2026-12-07', 'a', 1), row('2026-12-07', 'b', 1)];
    expect(buildTrend(rows, TODAY, {}).dayCount).toBe(1);
  });

  it('with no snapshots fills in a week from today', () => {
    const trend = buildTrend([], TODAY, {});
    expect(trend.filled).toBe(false);
    expect(trend.fillsFrom).toBe('2026-12-17');
  });

  it('does not count the filter against the snapshot days', () => {
    const rows = days(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    expect(buildTrend(rows, TODAY, { broker: 'nobody' }).filled).toBe(true);
  });
});
