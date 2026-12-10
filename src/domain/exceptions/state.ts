import type { SupabaseClient } from '@supabase/supabase-js';
import { ExceptionsRepository, type ExceptionData } from './repository';
import type { ResolvedRules, RuleKey } from './rules';
import { ExceptionRulesRepository } from './rules-repository';
import { ExceptionSnoozeService, type ActiveSnooze } from './snooze-service';
import { buildExceptionsView } from './view';

/** What Exceptions holds for an agency at `now`: its rules in force, snoozes in force and rows. */
export type ExceptionState = { rules: ResolvedRules; snoozes: ActiveSnooze[]; data: ExceptionData };

/**
 * Loads an agency's Exceptions as the page does, for callers with no session (the cron, with the
 * service role): every query filters by `agencyId`. Kept here so snoozes stay read only by this
 * domain (AD-071).
 */
export async function loadExceptionState(db: SupabaseClient, agencyId: string, timezone: string, now: Date): Promise<ExceptionState> {
  const [rules, snoozes] = await Promise.all([
    new ExceptionRulesRepository(db).resolve(agencyId),
    new ExceptionSnoozeService(db).listActive(agencyId, now),
  ]);
  const data = await new ExceptionsRepository(db).getDashboardData(agencyId, timezone, rules, now);
  return { rules, snoozes, data };
}

export type ExceptionRuleCount = { rule: RuleKey; count: number };

/** The page's open count (its tile) and its enabled rules' section counts, fullest first. */
export async function loadExceptionCounts(
  db: SupabaseClient,
  agencyId: string,
  timezone: string,
  now: Date,
): Promise<{ open: number; sections: ExceptionRuleCount[] }> {
  const { rules, snoozes, data } = await loadExceptionState(db, agencyId, timezone, now);
  const view = buildExceptionsView(data, rules, snoozes, now);
  return { open: view.tiles.open, sections: view.sections.map(({ rule, count }) => ({ rule, count })) };
}
