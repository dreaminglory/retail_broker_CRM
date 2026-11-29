import { z } from 'zod';
import { addDaysToKey, agencyDayRange } from '@/lib/time/agency-day';
import { RULE_DEFINITIONS, RULE_KEYS, SEVERITIES } from './rules';

/** The rules a deal item can be snoozed on (AD-071); the others never are. */
export const SNOOZABLE_RULES = ['deal_no_next_action', 'deal_stale'] as const;
export type SnoozableRule = (typeof SNOOZABLE_RULES)[number];

/** How far ahead a snooze may run, in agency days (spec rule 17, the table's CHECK). */
export const MAX_SNOOZE_DAYS = 31;

/**
 * The database's limit on `snoozed_until - now`: 31 days and 1 hour, because the 31 agency days
 * up to day +31's midnight hold an extra hour across the October clock change. Mirrors the CHECK
 * and `snooze_exception` (migration 20261129000006).
 */
export const MAX_SNOOZE_WINDOW_MS = MAX_SNOOZE_DAYS * 86_400_000 + 3_600_000;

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

/**
 * The dialog's choices from the agency's today (spec rule 17): tomorrow, in three days, the next
 * Monday after today, and the range a picked date may take.
 */
export function snoozePresets(today: string): { tomorrow: string; inThreeDays: string; nextMonday: string; min: string; max: string } {
  const [y, m, d] = today.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const toMonday = ((8 - weekday) % 7) || 7;
  return {
    tomorrow: addDaysToKey(today, 1),
    inThreeDays: addDaysToKey(today, 3),
    nextMonday: addDaysToKey(today, toMonday),
    min: addDaysToKey(today, 1),
    max: addDaysToKey(today, MAX_SNOOZE_DAYS),
  };
}

const ruleSettingSchema = z.object({
  key: z.enum(RULE_KEYS),
  enabled: z.boolean(),
  threshold: z.number(),
  severity: z.enum(SEVERITIES),
});

/**
 * The rule settings form (spec rule 19, AD-070): all five rules at once, each once. A threshold
 * stays in its rule's range (the table's CHECKs); "Owner deactivated" can't be switched off.
 * Comes out in the table's order.
 */
export const exceptionRulesSchema = z
  .array(ruleSettingSchema)
  .length(RULE_KEYS.length)
  .superRefine((rules, ctx) => {
    const keys = new Set(rules.map((rule) => rule.key));
    if (keys.size !== RULE_KEYS.length) ctx.addIssue({ code: 'custom', message: 'errors.validation' });
    rules.forEach((rule, index) => {
      const { min, max, canDisable } = RULE_DEFINITIONS[rule.key];
      if (!Number.isInteger(rule.threshold) || rule.threshold < min || rule.threshold > max) {
        ctx.addIssue({ code: 'custom', message: 'SettingsRules.errors.threshold', params: { index } });
      }
      if (!canDisable && !rule.enabled) {
        ctx.addIssue({ code: 'custom', message: 'SettingsRules.errors.alwaysOn', params: { index } });
      }
    });
  })
  .transform((rules) => [...rules].sort((a, b) => RULE_KEYS.indexOf(a.key) - RULE_KEYS.indexOf(b.key)));

export type ExceptionRulesInput = z.infer<typeof exceptionRulesSchema>;
