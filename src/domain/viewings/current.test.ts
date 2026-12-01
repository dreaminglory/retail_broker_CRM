import { describe, expect, it } from 'vitest';
import { nextChangeAt, onViewingUntil, type CurrentViewingRow } from './current';

// property-deals Task 15 (AC-11): "На оглед до 11:30" only inside a viewing's time window.

const viewing = (scheduled_at: string, duration_minutes = 45, status: CurrentViewingRow['status'] = 'scheduled'): CurrentViewingRow => ({
  scheduled_at,
  duration_minutes,
  status,
});

const at = (iso: string) => new Date(iso);

describe('onViewingUntil', () => {
  const tenFortyFive = viewing('2026-12-01T08:45:00Z'); // 10:45-11:30 in Sofia

  it('is the end of the viewing while it runs', () => {
    expect(onViewingUntil([tenFortyFive], at('2026-12-01T09:00:00Z'))).toBe('2026-12-01T09:30:00.000Z');
  });

  it('starts at the scheduled minute (inclusive)', () => {
    expect(onViewingUntil([tenFortyFive], at('2026-12-01T08:45:00Z'))).toBe('2026-12-01T09:30:00.000Z');
  });

  it('is null a moment before it starts', () => {
    expect(onViewingUntil([tenFortyFive], at('2026-12-01T08:44:59.999Z'))).toBeNull();
  });

  it('is null at its end (exclusive) and after', () => {
    expect(onViewingUntil([tenFortyFive], at('2026-12-01T09:30:00Z'))).toBeNull();
    expect(onViewingUntil([tenFortyFive], at('2026-12-01T12:00:00Z'))).toBeNull();
  });

  it('ignores a viewing that is not scheduled any more', () => {
    for (const status of ['done', 'cancelled', 'no_show'] as const) {
      expect(onViewingUntil([viewing('2026-12-01T08:45:00Z', 45, status)], at('2026-12-01T09:00:00Z'))).toBeNull();
    }
  });

  it('with two overlapping viewings, runs to the later end', () => {
    const later = viewing('2026-12-01T09:00:00Z', 60);
    expect(onViewingUntil([tenFortyFive, later], at('2026-12-01T09:10:00Z'))).toBe('2026-12-01T10:00:00.000Z');
  });

  it('is null with no viewings', () => {
    expect(onViewingUntil([], at('2026-12-01T09:00:00Z'))).toBeNull();
  });
});

// The chip is loaded once with the layout, so it must switch on at a later viewing's start as well
// as off at its end: the client re-checks at the next of these instants.
describe('nextChangeAt', () => {
  const tenFortyFive = viewing('2026-12-01T08:45:00Z'); // 08:45-09:30 UTC

  it('is the start of a viewing still ahead (the chip turns on then)', () => {
    expect(nextChangeAt([tenFortyFive], at('2026-12-01T07:00:00Z'))).toBe(Date.parse('2026-12-01T08:45:00Z'));
  });

  it('is the end of the viewing running now (the chip turns off then)', () => {
    expect(nextChangeAt([tenFortyFive], at('2026-12-01T09:00:00Z'))).toBe(Date.parse('2026-12-01T09:30:00Z'));
  });

  it('is the end, not the start, at the very minute it starts', () => {
    expect(nextChangeAt([tenFortyFive], at('2026-12-01T08:45:00Z'))).toBe(Date.parse('2026-12-01T09:30:00Z'));
  });

  it('takes the earliest change across viewings', () => {
    const afternoon = viewing('2026-12-01T13:00:00Z');
    expect(nextChangeAt([afternoon, tenFortyFive], at('2026-12-01T09:00:00Z'))).toBe(Date.parse('2026-12-01T09:30:00Z'));
    expect(nextChangeAt([afternoon, tenFortyFive], at('2026-12-01T09:30:00Z'))).toBe(Date.parse('2026-12-01T13:00:00Z'));
  });

  it('is null once every viewing has ended, and ignores ones not scheduled', () => {
    expect(nextChangeAt([tenFortyFive], at('2026-12-01T09:30:00Z'))).toBeNull();
    expect(nextChangeAt([viewing('2026-12-01T13:00:00Z', 45, 'cancelled')], at('2026-12-01T09:00:00Z'))).toBeNull();
    expect(nextChangeAt([], at('2026-12-01T09:00:00Z'))).toBeNull();
  });

  it('walks a later viewing on: off at render, on at its start, off at its end', () => {
    const rows = [tenFortyFive];
    let now = at('2026-12-01T07:00:00Z');
    expect(onViewingUntil(rows, now)).toBeNull();
    now = new Date(nextChangeAt(rows, now)!);
    expect(onViewingUntil(rows, now)).toBe('2026-12-01T09:30:00.000Z');
    now = new Date(nextChangeAt(rows, now)!);
    expect(onViewingUntil(rows, now)).toBeNull();
    expect(nextChangeAt(rows, now)).toBeNull();
  });
});
