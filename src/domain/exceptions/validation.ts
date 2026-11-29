import { z } from 'zod';
import { addDaysToKey, agencyDayRange } from '@/lib/time/agency-day';

/** The rules a deal item can be snoozed on (AD-071); the others never are. */
export const SNOOZABLE_RULES = ['deal_no_next_action', 'deal_stale'] as const;
export type SnoozableRule = (typeof SNOOZABLE_RULES)[number];

/** How far ahead a snooze may run, in agency days (spec rule 17, the table's CHECK). */
export const MAX_SNOOZE_DAYS = 31;

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** "Отложи до" (spec rule 17): the deal, its rule, the chosen agency date, an optional reason. */
export const snoozeSchema = z.object({
  opportunityId: z.string().uuid(),
  ruleKey: z.enum(SNOOZABLE_RULES),
  // A real calendar date: addDaysToKey round-trips only valid ones.
  date: z.string().refine((value) => DATE_KEY.test(value) && addDaysToKey(value, 0) === value),
  reason: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => (value ? value : undefined)),
});

export type SnoozeInput = z.infer<typeof snoozeSchema>;

/**
 * Null when the date is tomorrow up to day +31 of the agency's today, else the i18n key. Its
 * midnight is then after now and within the RPC's 31 days.
 */
export function snoozeDateError(date: string, today: string): string | null {
  return date > today && date <= addDaysToKey(today, MAX_SNOOZE_DAYS) ? null : 'ExceptionsPage.snooze.errors.until';
}

/** The agency midnight that starts the chosen date: "until Friday" returns on Friday morning. */
export function snoozeUntil(date: string, timezone: string): string {
  return new Date(agencyDayRange(date, timezone).from).toISOString();
}
