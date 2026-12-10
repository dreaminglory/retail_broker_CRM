import type { SupabaseClient } from '@supabase/supabase-js';
import { agencySettingsSchema } from '@/domain/agencies/settings';
import { DomainError } from '@/lib/errors';
import { agencyDateKey } from '@/lib/time/agency-day';
import { TZDate } from '@date-fns/tz';
import type { ExceptionData } from './repository';
import { RULE_KEYS, type ResolvedRules, type RuleKey } from './rules';
import type { ActiveSnooze } from './snooze-service';
import { loadExceptionState } from './state';

/**
 * Daily exception snapshots (AD-086): what Exceptions holds open at the agency's 08:xx, per rule
 * and responsible member, for the 12-week trend. The counts are the sections' (an overdue-tasks
 * row counts its tasks), snoozed deals left out unless the rule is critical, as the page does.
 */
export type SnapshotRow = { rule: RuleKey; broker_id: string | null; open_count: number; critical_count: number };

/** The owners of each rule's open items, one entry per item (`overdue_tasks`: per task). */
function ownersByRule(data: ExceptionData, snoozed: ReadonlySet<string>, rules: ResolvedRules): Record<RuleKey, (string | null)[]> {
  const deals = (rule: RuleKey, rows: { id: string; assigned_to: string | null }[]) =>
    rows.filter((row) => rules[rule].severity === 'critical' || !snoozed.has(row.id)).map((row) => row.assigned_to);
  return {
    unassigned_inquiry: data.unassignedInquiries.map(() => null),
    owner_deactivated: (data.ownerDeactivated?.items ?? []).map((item) => item.owner_id),
    overdue_tasks: data.overdueTasksByBroker.flatMap((b) => Array<string>(b.overdue_count).fill(b.broker_id)),
    deal_no_next_action: deals('deal_no_next_action', data.atRiskOpportunities),
    deal_stale: deals('deal_stale', data.staleOpportunities),
    mandate_expiring: data.expiringMandates.map((m) => m.assigned_to),
    deposit_no_contract: data.depositsWithoutContract.map((d) => d.assigned_to),
  };
}

/**
 * One row per enabled rule and member with open items, plus a no-owner row for every enabled rule
 * (zero when none), so a day with nothing open is still a snapshot day. Pure.
 */
export function snapshotRows(data: ExceptionData, rules: ResolvedRules, snoozes: readonly ActiveSnooze[], now: Date): SnapshotRow[] {
  // A snooze in force applies to whichever deal section holds the deal (AD-071).
  const snoozed = new Set(snoozes.filter((s) => new Date(s.snoozedUntil).getTime() > now.getTime()).map((s) => s.opportunityId));
  const owners = ownersByRule(data, snoozed, rules);
  return RULE_KEYS.filter((rule) => rules[rule].enabled).flatMap((rule) => {
    const counts = new Map<string | null, number>([[null, 0]]);
    for (const owner of owners[rule]) counts.set(owner, (counts.get(owner) ?? 0) + 1);
    const critical = rules[rule].severity === 'critical';
    return [...counts].map(([broker_id, open_count]) => ({ rule, broker_id, open_count, critical_count: critical ? open_count : 0 }));
  });
}

const SNAPSHOT_HOUR = 8;

/** The agency's 08:xx, any day of the week (the plan's answer 3). */
export function isSnapshotTime(timezone: string, now: Date): boolean {
  return new TZDate(now, timezone).getHours() === SNAPSHOT_HOUR;
}

export type SnapshotRunResult = { due: number; written: number; failed: number };

/**
 * Takes the day's snapshot for every agency at its local 08:xx, with the service role. Every query
 * filters by the agency (the role bypasses RLS). One agency failing doesn't stop the rest.
 */
export class ExceptionSnapshotService {
  constructor(private readonly db: SupabaseClient) {}

  async record(agencyId: string, timezone: string, now: Date): Promise<number> {
    const { rules, snoozes, data } = await loadExceptionState(this.db, agencyId, timezone, now);
    const { data: written, error } = await this.db.rpc('record_exception_snapshot', {
      p_agency: agencyId,
      p_day: agencyDateKey(timezone, now),
      p_rows: snapshotRows(data, rules, snoozes, now),
    });
    if (error) throw new DomainError('errors.saveFailed', `Failed to record the exception snapshot: ${error.message}`);
    return written as number;
  }

  async runDueAgencies(now: Date): Promise<SnapshotRunResult> {
    const { data, error } = await this.db.from('agencies').select('id, settings').order('id');
    if (error) throw new DomainError('errors.loadFailed', `Failed to load agencies: ${error.message}`);
    const result: SnapshotRunResult = { due: 0, written: 0, failed: 0 };
    for (const agency of data ?? []) {
      const parsed = agencySettingsSchema.safeParse(agency.settings);
      const timezone = (parsed.success ? parsed.data : agencySettingsSchema.parse({})).timezone;
      if (!isSnapshotTime(timezone, now)) continue;
      result.due++;
      try {
        result.written += await this.record(agency.id, timezone, now);
      } catch (error) {
        result.failed++;
        console.error(`Exception snapshot failed for agency ${agency.id}:`, error);
      }
    }
    return result;
  }
}
