import { describe, expect, it } from 'vitest';
import {
  inRange,
  localDateKey,
  monthGrid,
  monthStart,
  nextMonday,
  parsePickerValue,
  parseTypedTime,
  timeSlots,
  toPickerValue,
  weekdayIndex,
} from './calendar-grid';

describe('parsePickerValue', () => {
  it('splits a datetime value', () => {
    expect(parsePickerValue('2026-11-30T09:30')).toEqual({ date: '2026-11-30', time: '09:30' });
  });

  it('reads a date-only value', () => {
    expect(parsePickerValue('2026-11-30')).toEqual({ date: '2026-11-30', time: null });
  });

  it.each(['', null, undefined, 'tomorrow', '2026-02-30', '2026-11-30T24:00', '2026-11-30T10:60'])(
    'rejects %s',
    (value) => {
      expect(parsePickerValue(value)).toBeNull();
    },
  );
});

describe('toPickerValue', () => {
  it('joins date and time, or keeps the date alone', () => {
    expect(toPickerValue('2026-11-30', '14:00')).toBe('2026-11-30T14:00');
    expect(toPickerValue('2026-11-30', null)).toBe('2026-11-30');
  });
});

describe('month helpers', () => {
  it('finds the first of the month, across year ends', () => {
    expect(monthStart('2026-11-30')).toBe('2026-11-01');
    expect(monthStart('2026-12-15', 1)).toBe('2027-01-01');
    expect(monthStart('2026-01-31', -1)).toBe('2025-12-01');
  });

  it('numbers weekdays from Monday', () => {
    expect(weekdayIndex('2026-11-30')).toBe(0); // Monday
    expect(weekdayIndex('2026-11-29')).toBe(6); // Sunday
  });

  it('builds six Monday-first weeks around the month', () => {
    const grid = monthGrid('2026-11-17');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2026-10-26'); // November 2026 starts on a Sunday
    expect(grid[6]).toBe('2026-11-01');
    expect(grid[41]).toBe('2026-12-06');
    expect(grid.every((key) => weekdayIndex(key) === grid.indexOf(key) % 7)).toBe(true);
  });

  it('starts on the 1st when the month starts on a Monday', () => {
    expect(monthGrid('2026-06-10')[0]).toBe('2026-06-01');
  });
});

describe('inRange', () => {
  it('is inclusive and treats missing bounds as open', () => {
    expect(inRange('2026-11-30', '2026-11-30', '2026-12-01')).toBe(true);
    expect(inRange('2026-11-29', '2026-11-30')).toBe(false);
    expect(inRange('2026-12-02', null, '2026-12-01')).toBe(false);
    expect(inRange('2030-01-01')).toBe(true);
  });
});

describe('timeSlots', () => {
  it('lists half-hour slots including the last hour', () => {
    const slots = timeSlots(8, 10);
    expect(slots).toEqual(['08:00', '08:30', '09:00', '09:30', '10:00']);
  });
});

describe('parseTypedTime', () => {
  it.each([
    ['9', '09:00'],
    ['930', '09:30'],
    ['9:30', '09:30'],
    ['09.30', '09:30'],
    [' 14:05 ', '14:05'],
    ['23:59', '23:59'],
  ])('reads %s as %s', (input, expected) => {
    expect(parseTypedTime(input)).toBe(expected);
  });

  it.each(['', '24:00', '9:60', 'noon', '12345'])('rejects %s', (input) => {
    expect(parseTypedTime(input)).toBeNull();
  });
});

describe('nextMonday', () => {
  it('is the following Monday, a week ahead on a Monday', () => {
    expect(nextMonday('2026-12-02')).toBe('2026-12-07');
    expect(nextMonday('2026-11-30')).toBe('2026-12-07');
    expect(nextMonday('2026-12-06')).toBe('2026-12-07');
  });
});

describe('localDateKey', () => {
  it('formats the local wall-clock date', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
