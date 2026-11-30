import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';

/** Founder-changeable default (AD-073): the follow-up after a viewing is due at 10:00 agency time. */
export const FOLLOW_UP_HOUR = 10;

/**
 * The proposed follow-up after a viewing: the next agency day at 10:00, as the agency wall-clock
 * value the date picker and `parseAgencyLocal` use (`YYYY-MM-DDTHH:mm`).
 */
export function followUpDueDefault(timezone: string, now: Date = new Date()): string {
  const day = addDaysToKey(agencyDateKey(timezone, now), 1);
  return `${day}T${String(FOLLOW_UP_HOUR).padStart(2, '0')}:00`;
}
