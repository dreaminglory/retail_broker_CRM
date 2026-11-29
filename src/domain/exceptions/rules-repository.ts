import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import { resolveRules, type ExceptionRuleRow, type ResolvedRules } from './rules';

/** Reads `exception_rules` (AD-070). Any member may read their agency's rules (RLS). */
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
}
