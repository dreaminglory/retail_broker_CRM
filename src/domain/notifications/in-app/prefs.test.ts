import { describe, expect, it } from 'vitest';
import { isKindOn, updateNotificationPrefSchema, withPref } from './prefs';

describe('notification preferences', () => {
  it('treats a missing key as on', () => {
    expect(isKindOn({}, 'task_assigned')).toBe(true);
    expect(isKindOn({ task_assigned: false }, 'task_assigned')).toBe(false);
    expect(isKindOn(null, 'deal_assigned')).toBe(true);
  });

  it('sets one kind and keeps the others', () => {
    expect(withPref({ deal_assigned: false }, 'task_assigned', false)).toEqual({ deal_assigned: false, task_assigned: false });
    expect(withPref(null, 'deal_assigned', true)).toEqual({ deal_assigned: true });
  });

  it('accepts only the four kinds and a boolean', () => {
    expect(updateNotificationPrefSchema.safeParse({ kind: 'property_assigned', enabled: false }).success).toBe(true);
    expect(updateNotificationPrefSchema.safeParse({ kind: 'mentions', enabled: false }).success).toBe(false);
    expect(updateNotificationPrefSchema.safeParse({ kind: 'deal_assigned', enabled: 'no' }).success).toBe(false);
  });
});
