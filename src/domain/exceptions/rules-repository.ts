import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { ProfileRepository } from '@/domain/profiles/repository';
import { resolveRules, type ExceptionRuleRow, type ResolvedRules } from './rules';
import type { ExceptionRulesInput } from './validation';

/** "Последна промяна: <name> · <time>" on the settings screen (spec rule 19). */
export type RulesLastChange = { by: string; name: string; at: string };

/** Reads and saves `exception_rules` (AD-070). Any member reads; owners and managers save (RLS). */
export class ExceptionRulesRepository {
  constructor(private readonly db: SupabaseClient) {}

  async findAll(agencyId: string): Promise<ExceptionRuleRow[]> {
    const { data, error } = await this.db
      .from('exception_rules')
      .select('rule_key, enabled, threshold, severity, updated_by, updated_at')
      .eq('agency_id', agencyId);
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch exception rules: ${error.message}`);
    return (data ?? []) as ExceptionRuleRow[];
  }

  /** The five rules in force: saved rows over the defaults. */
  async resolve(agencyId: string): Promise<ResolvedRules> {
    return resolveRules(await this.findAll(agencyId));
  }

  /**
   * Saves all five rules in one upsert, in the saver's name (the policies require it). The
   * `updated_at` trigger stamps the time. Takes effect on the next load everywhere (rule 20).
   */
  async saveAll(agencyId: string, userId: string, rules: ExceptionRulesInput): Promise<void> {
    const { error } = await this.db.from('exception_rules').upsert(
      rules.map((rule) => ({
        agency_id: agencyId,
        rule_key: rule.key,
        enabled: rule.enabled,
        threshold: rule.threshold,
        severity: rule.severity,
        updated_by: userId,
      })),
      { onConflict: 'agency_id,rule_key' },
    );
    if (error) throw new DomainError('errors.saveFailed', `Failed to save exception rules: ${error.message}`);
  }

  /** The latest saved row's author and time; null while every rule is at its default. */
  async lastChange(agencyId: string): Promise<RulesLastChange | null> {
    const { data, error } = await this.db
      .from('exception_rules')
      .select('updated_by, updated_at')
      .eq('agency_id', agencyId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch the last rules change: ${error.message}`);
    if (!data?.updated_by) return null;

    const profile = (await new ProfileRepository(this.db).getProfilesByIds([data.updated_by])).get(data.updated_by);
    const name = profile ? profile.display_name || profile.email.split('@')[0] : data.updated_by.substring(0, 8);
    return { by: data.updated_by, name, at: data.updated_at };
  }
}
