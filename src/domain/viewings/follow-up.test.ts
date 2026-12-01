import { describe, expect, it } from 'vitest';
import { parseAgencyLocal } from '@/lib/time/agency-day';
import { followUpDueDefault, FOLLOW_UP_HOUR } from './follow-up';

const SOFIA = 'Europe/Sofia';

describe('followUpDueDefault (AD-073: the next agency day 10:00)', () => {
  it('is tomorrow 10:00 agency time', () => {
    expect(followUpDueDefault(SOFIA, new Date('2026-11-30T14:00:00Z'))).toBe('2026-12-01T10:00');
    expect(FOLLOW_UP_HOUR).toBe(10);
  });

  it('counts the day in agency time, not UTC, just after local midnight', () => {
    // 00:30 on 1 Dec in Sofia is still 30 Nov in UTC.
    expect(followUpDueDefault(SOFIA, new Date('2026-11-30T22:30:00Z'))).toBe('2026-12-02T10:00');
  });

  it('lands on 10:00 local across the October clock change', () => {
    // 24 Oct 23:30 EEST; the clocks go back at 04:00 on 25 Oct.
    const due = followUpDueDefault(SOFIA, new Date('2026-10-24T20:30:00Z'));
    expect(due).toBe('2026-10-25T10:00');
    expect(parseAgencyLocal(due, SOFIA)!.toISOString()).toBe('2026-10-25T08:00:00.000Z');
  });

  it('lands on 10:00 local across the March clock change', () => {
    const due = followUpDueDefault(SOFIA, new Date('2027-03-27T12:00:00Z'));
    expect(parseAgencyLocal(due, SOFIA)!.toISOString()).toBe('2027-03-28T07:00:00.000Z');
  });
});
