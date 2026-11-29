import { describe, expect, it } from 'vitest';
import { deskKpis, deskWindowStart, durationParts, median, type DeskKpiRow } from './desk-kpis';

const TZ = 'Europe/Sofia';
// 14:00 in Sofia (UTC+2 in November).
const NOW = new Date('2026-11-29T12:00:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let n = 0;
function row(agoMs: number, status: DeskKpiRow['status'], replyAfterMs: number | null = null, caller = `Caller ${++n}`): DeskKpiRow {
  const received = NOW.getTime() - agoMs;
  return {
    id: `id-${String(n).padStart(3, '0')}`,
    status,
    received_at: new Date(received).toISOString(),
    contacted_at: replyAfterMs == null ? null : new Date(received + replyAfterMs).toISOString(),
    caller_name: caller,
    caller_phone: null,
    source_id: `source-${n}`,
  };
}

describe('deskKpis', () => {
  // As the work-views seed: replies after 8, 12, 25, 40 and 180 minutes (median 25), one
  // converted, a dismissal with no contacted_at, one 40 days ago; plus today's new ones.
  // Imports never reach this function (the query leaves them out).
  const rows = [
    row(12 * MIN, 'new', null, 'Known buyer'),
    row(20 * MIN, 'new'),
    row(2 * HOUR, 'new', null, 'Georgi'),
    row(5 * HOUR, 'new', null, 'Waited longest today'),
    row(2 * DAY, 'contacted', 8 * MIN),
    row(5 * DAY, 'contacted', 12 * MIN),
    row(9 * DAY, 'converted', 25 * MIN),
    row(14 * DAY, 'contacted', 40 * MIN),
    row(20 * DAY, 'contacted', 3 * HOUR),
    row(6 * DAY, 'dismissed'),
    row(10 * DAY, 'contacted'), // past `new` before phone-loop: contacted_at NULL, not in the median
    row(40 * DAY, 'contacted', 5 * MIN), // outside the window
  ];

  it('matches the hand count (AC-2)', () => {
    expect(deskKpis(rows, NOW, TZ)).toEqual({
      newToday: 4, // 12 min, 20 min, 2 h and 5 h ago are all after 00:00 Sofia
      newTodayOpen: 4,
      medianReplyMinutes: 25, // 8, 12, 25, 40, 180
      replies: 5,
      waiting: 2, // 2 h and 5 h; 12 and 20 min are under an hour
      longestWaiter: { caller: 'Waited longest today', sourceId: rows[3].source_id, receivedAt: rows[3].received_at },
      conversionPercent: 9, // 1 converted of 11 in the window
      windowTotal: 11,
    });
  });

  it('counts an old `new` inquiry as waiting though it is outside the window', () => {
    const old = row(45 * DAY, 'new', null, 'Forgotten');
    const kpis = deskKpis([old, row(2 * HOUR, 'new')], NOW, TZ);
    expect(kpis.waiting).toBe(2);
    expect(kpis.longestWaiter?.caller).toBe('Forgotten');
    expect(kpis.windowTotal).toBe(1);
  });

  it('uses the phone for a waiter with no name', () => {
    const anonymous = { ...row(3 * HOUR, 'new'), caller_name: null, caller_phone: '+359888000000' };
    expect(deskKpis([anonymous], NOW, TZ).longestWaiter?.caller).toBe('+359888000000');
  });

  it('counts today from agency midnight, not UTC midnight', () => {
    // 23:30 Sofia yesterday = 21:30 UTC yesterday; 00:30 Sofia today = 22:30 UTC yesterday.
    const yesterday = { ...row(0, 'contacted'), received_at: '2026-11-28T21:30:00Z' };
    const today = { ...row(0, 'contacted'), received_at: '2026-11-28T22:30:00Z' };
    expect(deskKpis([yesterday, today], NOW, TZ).newToday).toBe(1);
  });

  it('shows nothing measured on empty data (rule 6)', () => {
    expect(deskKpis([], NOW, TZ)).toEqual({
      newToday: 0,
      newTodayOpen: 0,
      medianReplyMinutes: null,
      replies: 0,
      waiting: 0,
      longestWaiter: null,
      conversionPercent: null,
      windowTotal: 0,
    });
  });

  it('starts the window 29 agency days before today', () => {
    expect(deskWindowStart(NOW, TZ).toISOString()).toBe('2026-10-30T22:00:00.000Z');
  });
});

describe('median', () => {
  it('takes the middle of an odd count and the mean of the middle two of an even count', () => {
    expect(median([40, 8, 25])).toBe(25);
    expect(median([8, 12, 25, 40])).toBe(18.5);
    expect(median([7])).toBe(7);
    expect(median([])).toBeNull();
  });
});

describe('durationParts (rule 6)', () => {
  it('reads minutes under an hour, hours and minutes under a day, else days', () => {
    expect(durationParts(14.4)).toEqual({ minutes: 14 });
    expect(durationParts(59.4)).toEqual({ minutes: 59 });
    expect(durationParts(60)).toEqual({ hours: 1, minutes: 0 });
    expect(durationParts(72)).toEqual({ hours: 1, minutes: 12 });
    expect(durationParts(24 * 60 - 1)).toEqual({ hours: 23, minutes: 59 });
    expect(durationParts(24 * 60)).toEqual({ days: 1 });
    expect(durationParts(3.6 * 24 * 60)).toEqual({ days: 4 });
    expect(durationParts(-3)).toEqual({ minutes: 0 });
  });
});
