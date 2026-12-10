import { describe, expect, it } from 'vitest';
import { waitParts } from './wait';

describe('waitParts', () => {
  it.each([
    [30, 'seconds'],
    [12 * 60, 'minutes'],
    [3600, 'hours'],
    [2 * 3600 + 5 * 60, 'hoursMinutes'],
    [24 * 3600, 'days'],
    [27 * 3600, 'daysHours'],
  ] as const)('%d s is %s', (seconds, key) => {
    expect(waitParts(seconds).key).toBe(key);
  });

  it('rounds to the nearest minute', () => {
    expect(waitParts(89)).toEqual({ key: 'minutes', values: { count: 1 } });
    expect(waitParts(3599)).toEqual({ key: 'hours', values: { hours: 1 } });
  });
});
