import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { ProfileRepository } from '@/domain/profiles/repository';
import type { SnoozableRule, SnoozeInput } from './validation';
import { snoozeUntil } from './validation';

/** An open snooze on a deal item (AD-071), with who snoozed it. */
export type ActiveSnooze = {
  id: string;
  opportunityId: string;
  ruleKey: SnoozableRule;
  snoozedBy: string;
  snoozedByName: string;
  snoozedUntil: string;
  reason: string | null;
  createdAt: string;
};

/** RPC refusals are i18n keys (the migration's header); anything else is a save failure. */
export function snoozeWriteFailure(error: { code?: string; message: string }): DomainError {
  if (error.code === 'P0001' && (/^ExceptionsPage\.snooze\.errors\.\w+$/.test(error.message) || error.message === 'errors.forbidden')) {
    return new DomainError(error.message);
  }
  // Two snoozes of one deal at the same moment: the second meets the one-open-per-deal index.
  if (error.code === '23505' && error.message.includes('uq_exception_snoozes_open')) {
    return new DomainError('ExceptionsPage.snooze.errors.concurrent', error.message);
  }
  return new DomainError('errors.saveFailed', `Failed to write a snooze: ${error.message}`);
}

/**
 * Snoozes on Exceptions (AD-071). Read only by the Exceptions view: Today, the deal list, Smart
 * Lists and the digest never call this. Writes go through the two RPCs.
 */
export class ExceptionSnoozeService {
  private readonly profiles: ProfileRepository;

  constructor(private readonly db: SupabaseClient) {
    this.profiles = new ProfileRepository(db);
  }

  /** The agency's snoozes in force at `now`: open, and not yet past their date. */
  async listActive(agencyId: string, now: Date = new Date()): Promise<ActiveSnooze[]> {
    const { data, error } = await this.db
      .from('exception_snoozes')
      .select('id, opportunity_id, rule_key, snoozed_by, snoozed_until, reason, created_at')
      .eq('agency_id', agencyId)
      .is('ended_at', null)
      .gt('snoozed_until', now.toISOString())
      .order('snoozed_until', { ascending: true });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch snoozes: ${error.message}`);

    const rows = data ?? [];
    const names = await this.profiles.getProfilesByIds([...new Set(rows.map((row) => row.snoozed_by as string))]);
    return rows.map((row) => {
      const profile = names.get(row.snoozed_by);
      return {
        id: row.id,
        opportunityId: row.opportunity_id,
        ruleKey: row.rule_key as SnoozableRule,
        snoozedBy: row.snoozed_by,
        snoozedByName: profile ? profile.display_name || profile.email.split('@')[0] : row.snoozed_by.substring(0, 8),
        snoozedUntil: row.snoozed_until,
        reason: row.reason,
        createdAt: row.created_at,
      };
    });
  }

  /** Snoozes the deal item until the agency midnight starting `input.date`; ends any open one. */
  async snooze(input: SnoozeInput, timezone: string): Promise<string> {
    const { data, error } = await this.db.rpc('snooze_exception', {
      p_opportunity_id: input.opportunityId,
      p_rule_key: input.ruleKey,
      p_until: snoozeUntil(input.date, timezone),
      p_reason: input.reason ?? null,
    });
    if (error) throw snoozeWriteFailure(error);
    return data as string;
  }

  /** "Върни сега". */
  async end(id: string): Promise<void> {
    const { error } = await this.db.rpc('end_exception_snooze', { p_id: id });
    if (error) throw snoozeWriteFailure(error);
  }
}
