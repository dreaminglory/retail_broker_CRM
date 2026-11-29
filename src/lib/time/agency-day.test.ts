import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDaysToKey, agencyDateKey, agencyDayRange, bucketByAgencyDay, getStaleThreshold, getTodayWindows, isDigestTime, parseAgencyDay, parseAgencyLocal, toAgencyLocalInput, todayBucket, weekWindow } from './agency-day';

const SOFIA = 'Europe/Sofia';
const utc = (iso: string) => new Date(iso).toISOString();

describe('relative ranges', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-10T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stale threshold is the start of the day 7 days ago, agency time', () => {
    expect(utc(getStaleThreshold(SOFIA))).toBe('2026-01-02T22:00:00.000Z');
  });
});

describe('parseAgencyLocal', () => {
  it('reads a datetime-local value as Sofia winter time (UTC+2)', () => {
    expect(parseAgencyLocal('2026-01-15T14:00', SOFIA)?.toISOString()).toBe('2026-01-15T12:00:00.000Z');
  });

  it('reads summer values as UTC+3, across the DST change', () => {
    expect(parseAgencyLocal('2026-07-15T14:00', SOFIA)?.toISOString()).toBe('2026-07-15T11:00:00.000Z');
  });

  it('keeps an instant that already carries an offset', () => {
    expect(parseAgencyLocal('2026-01-15T12:00:00.000Z', SOFIA)?.toISOString()).toBe('2026-01-15T12:00:00.000Z');
    expect(parseAgencyLocal('2026-01-15T14:00:00+02:00', SOFIA)?.toISOString()).toBe('2026-01-15T12:00:00.000Z');
  });

  it('rejects values that are not a date and time', () => {
    expect(parseAgencyLocal('2026-01-15T25:00:00Z', SOFIA)).toBeNull();
    expect(parseAgencyLocal('2026-01-15', SOFIA)).toBeNull();
    expect(parseAgencyLocal('tomorrow', SOFIA)).toBeNull();
  });
});

describe('Today buckets', () => {
  // Thursday 15 January 2026, 13:30 in Sofia
  const now = new Date('2026-01-15T11:30:00Z');

  it.each([
    ['2026-01-15T07:00:00Z', 'overdue'], // 09:00 today, already past
    ['2026-01-14T10:00:00Z', 'overdue'],
    ['2026-01-15T12:00:00Z', 'dueToday'], // 14:00 today (AC-6.2-1)
    ['2026-01-15T21:59:00Z', 'dueToday'], // 23:59 today
    ['2026-01-15T22:00:00Z', 'upcoming'], // 00:00 tomorrow
    ['2026-01-18T21:59:00Z', 'upcoming'], // 23:59 on day +3
    ['2026-01-18T22:00:00Z', 'later'],
  ] as const)('a task due %s is in %s', (dueAt, bucket) => {
    expect(todayBucket(dueAt, SOFIA, now)).toBe(bucket);
  });

  it('a task due earlier today is overdue, not also due today', () => {
    const w = getTodayWindows(SOFIA, now);
    expect(w.overdueBefore).toBe('2026-01-15T11:30:00.000Z');
    expect(w.dueToday).toEqual({ from: '2026-01-15T11:30:00.000Z', before: '2026-01-15T22:00:00.000Z' });
    expect(w.upcoming).toEqual({ from: '2026-01-15T22:00:00.000Z', before: '2026-01-18T22:00:00.000Z' });
  });

  it('today ends at agency midnight on the 25-hour day when DST ends', () => {
    const w = getTodayWindows(SOFIA, new Date('2026-10-25T12:00:00Z'));
    expect(w.dueToday.before).toBe('2026-10-25T22:00:00.000Z');
  });

  it('a late-evening UTC time is already tomorrow in Sofia (summer)', () => {
    const w = getTodayWindows(SOFIA, new Date('2026-07-15T21:30:00Z'));
    expect(w.dueToday.before).toBe('2026-07-16T21:00:00.000Z');
  });
});

describe('toAgencyLocalInput', () => {
  it('shows a stored instant as the agency wall clock for a datetime-local input', () => {
    expect(toAgencyLocalInput('2026-01-15T12:00:00.000Z', SOFIA)).toBe('2026-01-15T14:00');
    expect(toAgencyLocalInput('2026-07-15T21:30:00.000Z', SOFIA)).toBe('2026-07-16T00:30');
  });
});

describe('agencyDateKey', () => {
  it('is the agency-local date, not the UTC date', () => {
    expect(agencyDateKey(SOFIA, new Date('2026-01-14T22:30:00Z'))).toBe('2026-01-15');
    expect(agencyDateKey(SOFIA, new Date('2026-01-15T21:30:00Z'))).toBe('2026-01-15');
    expect(agencyDateKey('UTC', new Date('2026-01-14T22:30:00Z'))).toBe('2026-01-14');
  });
});

describe('isDigestTime', () => {
  it('holds from 08:00 to 08:59 Sofia on a winter weekday (UTC+2)', () => {
    expect(isDigestTime(SOFIA, new Date('2026-01-12T05:59:00Z'))).toBe(false); // 07:59, a Monday
    expect(isDigestTime(SOFIA, new Date('2026-01-12T06:00:00Z'))).toBe(true);
    expect(isDigestTime(SOFIA, new Date('2026-01-12T06:59:00Z'))).toBe(true);
    expect(isDigestTime(SOFIA, new Date('2026-01-12T07:00:00Z'))).toBe(false);
  });

  it('holds from 08:00 to 08:59 Sofia on a summer weekday (UTC+3)', () => {
    expect(isDigestTime(SOFIA, new Date('2026-07-15T04:59:00Z'))).toBe(false); // 07:59, a Wednesday
    expect(isDigestTime(SOFIA, new Date('2026-07-15T05:00:00Z'))).toBe(true);
    expect(isDigestTime(SOFIA, new Date('2026-07-15T05:59:00Z'))).toBe(true);
    expect(isDigestTime(SOFIA, new Date('2026-07-15T06:00:00Z'))).toBe(false);
  });

  it('matches exactly one of the 05:00 and 06:00 UTC crons in each season', () => {
    // The 05:00 and 06:00 UTC crons: only one of them is 08:xx Sofia in each season.
    expect(isDigestTime(SOFIA, new Date('2026-01-12T05:00:00Z'))).toBe(false);
    expect(isDigestTime(SOFIA, new Date('2026-01-12T06:00:00Z'))).toBe(true);
    expect(isDigestTime(SOFIA, new Date('2026-07-15T05:00:00Z'))).toBe(true);
    expect(isDigestTime(SOFIA, new Date('2026-07-15T06:00:00Z'))).toBe(false);
  });

  it('is false at the weekend and true on Monday and Friday', () => {
    expect(isDigestTime(SOFIA, new Date('2026-01-10T06:30:00Z'))).toBe(false); // Saturday
    expect(isDigestTime(SOFIA, new Date('2026-01-11T06:30:00Z'))).toBe(false); // Sunday
    expect(isDigestTime(SOFIA, new Date('2026-01-12T06:30:00Z'))).toBe(true); // Monday
    expect(isDigestTime(SOFIA, new Date('2026-01-16T06:30:00Z'))).toBe(true); // Friday
  });

  it('uses the weekday of the agency, not of UTC', () => {
    expect(isDigestTime('Pacific/Auckland', new Date('2026-01-11T19:30:00Z'))).toBe(true); // Mon 08:30 NZDT
    expect(isDigestTime('Pacific/Auckland', new Date('2026-01-09T19:30:00Z'))).toBe(false); // Sat 08:30 NZDT
  });
});

describe('week strip days (spec work-views rule 9, FR-TOD-06)', () => {
  it('reads ?day= as an agency date, today or later; anything else is today', () => {
    expect(parseAgencyDay('2026-11-26', '2026-11-23')).toBe('2026-11-26');
    expect(parseAgencyDay('2026-11-23', '2026-11-23')).toBe('2026-11-23');
    expect(parseAgencyDay('2026-11-22', '2026-11-23')).toBe('2026-11-23');
    expect(parseAgencyDay('2026-02-30', '2026-01-10')).toBe('2026-01-10');
    expect(parseAgencyDay('26.11.2026', '2026-11-23')).toBe('2026-11-23');
    expect(parseAgencyDay(undefined, '2026-11-23')).toBe('2026-11-23');
    expect(parseAgencyDay(['2026-11-25', 'x'], '2026-11-23')).toBe('2026-11-25');
  });

  it('adds calendar days to a date key across month, year and DST changes', () => {
    expect(addDaysToKey('2026-11-29', 3)).toBe('2026-12-02');
    expect(addDaysToKey('2026-12-30', 7)).toBe('2027-01-06');
    expect(addDaysToKey('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDaysToKey('2026-10-26', -1)).toBe('2026-10-25');
  });

  it('shows seven days from today and moves by seven, never before this week', () => {
    expect(weekWindow('2026-11-23', '2026-11-23')).toEqual({
      days: ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'],
      prev: null,
      next: '2026-11-30',
    });
    expect(weekWindow('2026-11-29', '2026-11-23').days[0]).toBe('2026-11-23');
    expect(weekWindow('2026-12-02', '2026-11-23')).toMatchObject({ prev: '2026-11-23', next: '2026-12-07' });
    expect(weekWindow('2026-12-02', '2026-11-23').days[0]).toBe('2026-11-30');
  });

  it('gives an agency day as a UTC range: 23 hours in late March, 25 in late October', () => {
    expect(agencyDayRange('2026-01-15', SOFIA)).toEqual({ from: '2026-01-14T22:00:00.000Z', before: '2026-01-15T22:00:00.000Z' });
    expect(agencyDayRange('2026-03-29', SOFIA)).toEqual({ from: '2026-03-28T22:00:00.000Z', before: '2026-03-29T21:00:00.000Z' });
    expect(agencyDayRange('2026-10-25', SOFIA)).toEqual({ from: '2026-10-24T21:00:00.000Z', before: '2026-10-25T22:00:00.000Z' });
    expect(agencyDayRange('2026-11-23', SOFIA, 7)).toEqual({ from: '2026-11-22T22:00:00.000Z', before: '2026-11-29T22:00:00.000Z' });
  });

  it('buckets due times by agency-local date across the March change', () => {
    const counts = bucketByAgencyDay(
      [
        '2026-03-28T21:59:00Z', // 23:59 on the 28th (UTC+2)
        '2026-03-28T22:00:00Z', // 00:00 on the 29th
        '2026-03-29T20:59:00Z', // 23:59 on the 29th (UTC+3 since 03:00)
        '2026-03-29T21:00:00Z', // 00:00 on the 30th
        '2026-03-26T12:00:00Z', // before the window
        '2026-04-05T12:00:00Z', // after it
      ],
      SOFIA,
      '2026-03-28',
    );
    expect(counts).toHaveLength(7);
    expect(counts.slice(0, 3)).toEqual([
      { date: '2026-03-28', count: 1 },
      { date: '2026-03-29', count: 2 },
      { date: '2026-03-30', count: 1 },
    ]);
    expect(counts.reduce((sum, day) => sum + day.count, 0)).toBe(4);
  });

  it('buckets due times by agency-local date across the October change', () => {
    const counts = bucketByAgencyDay(
      ['2026-10-24T20:59:00Z', '2026-10-24T21:00:00Z', '2026-10-25T21:59:00Z', '2026-10-25T22:00:00Z'],
      SOFIA,
      '2026-10-24',
    );
    expect(counts.slice(0, 3).map((day) => day.count)).toEqual([1, 2, 1]);
  });
});
