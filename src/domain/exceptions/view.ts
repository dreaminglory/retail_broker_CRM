import type { ExceptionData } from './repository';
import { RULE_DEFINITIONS, SEVERITIES, type ResolvedRules, type RuleKey, type RuleUnit, type Severity } from './rules';

/** One rule's card on Exceptions: what its pill, tone and rule line need (spec rule 12). */
export type ExceptionSectionView = {
  rule: RuleKey;
  severity: Severity;
  threshold: number;
  unit: RuleUnit;
  /** Rows, except "Overdue tasks", which counts the tasks across brokers (as before). */
  count: number;
};

export type ExceptionsView = {
  /** Enabled rules, critical first, then attention, then info; ties keep today's order. */
  sections: ExceptionSectionView[];
};

/** The order Exceptions had before rules existed; severity sorts first. */
const BASE_ORDER: readonly RuleKey[] = ['unassigned_inquiry', 'owner_deactivated', 'overdue_tasks', 'deal_no_next_action', 'deal_stale'];

function countFor(rule: RuleKey, data: ExceptionData): number | null {
  switch (rule) {
    case 'unassigned_inquiry':
      return data.unassignedInquiries.length;
    case 'owner_deactivated':
      // Shown only while work is left with a deactivated member (data-history rule 12).
      return data.ownerDeactivated ? data.ownerDeactivated.items.length : null;
    case 'overdue_tasks':
      return data.overdueTasksByBroker.reduce((sum, broker) => sum + broker.overdue_count, 0);
    case 'deal_no_next_action':
      return data.atRiskOpportunities.length;
    case 'deal_stale':
      return data.staleOpportunities.length;
  }
}

/**
 * The Exceptions view model (plan answer 1): the repository has already applied the thresholds;
 * this drops the rules that are off and orders the rest by severity. Pure, so it is tested
 * without a database.
 */
export function buildExceptionsView(data: ExceptionData, rules: ResolvedRules): ExceptionsView {
  const rank = (severity: Severity) => SEVERITIES.indexOf(severity);
  const sections = BASE_ORDER.flatMap((rule): ExceptionSectionView[] => {
    const setting = rules[rule];
    const count = countFor(rule, data);
    if (!setting.enabled || count === null) return [];
    return [{ rule, severity: setting.severity, threshold: setting.threshold, unit: RULE_DEFINITIONS[rule].unit, count }];
  });
  // Array.prototype.sort is stable: equal severities keep BASE_ORDER.
  sections.sort((a, b) => rank(a.severity) - rank(b.severity));
  return { sections };
}
