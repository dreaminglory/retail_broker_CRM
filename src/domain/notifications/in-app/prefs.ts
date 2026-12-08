import { z } from 'zod';
import { NOTIFICATION_KINDS, type NotificationKind } from './types';

/** `profiles.notification_prefs`: a kind set to false is off; a missing key means on (AD-076). */
export type NotificationPrefs = Partial<Record<NotificationKind, boolean>>;

export const updateNotificationPrefSchema = z.object({
  kind: z.enum(NOTIFICATION_KINDS),
  enabled: z.boolean(),
});

export function isKindOn(prefs: NotificationPrefs | null | undefined, kind: NotificationKind): boolean {
  return prefs?.[kind] !== false;
}

export function withPref(prefs: NotificationPrefs | null | undefined, kind: NotificationKind, enabled: boolean): NotificationPrefs {
  return { ...(prefs ?? {}), [kind]: enabled };
}
