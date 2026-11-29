import type { ExceptionData } from './repository';
import { RULE_DEFINITIONS, SEVERITIES, type ResolvedRules, type RuleKey, type RuleUnit, type Severity } from './rules';
import type { ActiveSnooze } from './snooze-service';

/** A snoozed deal row, shown in its section's "Отложени" list (spec rule 17). */
export type SnoozedItem = ActiveSnooze & { title: string };

/** One rule's card on Exceptions: what its pill, tone and rule line need (spec rule 12). */
export type ExceptionSectionView = {
  rule: RuleKey;
  severity: Severity;
  threshold: number;
  unit: RuleUnit;
  /** Open rows, except "Overdue tasks", which counts the tasks across brokers (as before). */
  count: number;
  /** Deal rows snoozed out of this section, earliest return first; empty for other rules. */
  snoozed: SnoozedItem[];
};

export type ExceptionsView = {
  /** Enabled rules, critical first, then attention, then info; ties keep today's order. */
  sections: ExceptionSectionView[];
};

/** The order Exceptions had before rules existed; severity sorts first. */
const BASE_ORDER: readonly RuleKey[] = ['unassigned_inquiry', 'owner_deactivated', 'overdue_tasks', 'deal_no_next_action', 'deal_stale'];

const DEAL_ROWS: Partial<Record<RuleKey, (data: ExceptionData) => { id: string; title: string }[]>> = {
  deal_no_next_action: (data) => data.atRiskOpportunities,
  deal_stale: (data) => data.staleOpportunities,
};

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
 * this drops the rules that are off, orders the rest by severity and moves snoozed deal rows into
 * their section's "Отложени" list. A snooze is per deal (one open at a time), so it applies to
 * whichever deal section holds the deal now; it lapses at `snoozedUntil` and never applies on a
 * critical rule (AD-071). Pure, so it is tested without a database.
 */
export function buildExceptionsView(
  data: ExceptionData,
  rules: ResolvedRules,
  snoozes: readonly ActiveSnooze[] = [],
  now: Date = new Date(),
): ExceptionsView {
  const rank = (severity: Severity) => SEVERITIES.indexOf(severity);
  const inForce = new Map(
    snoozes.filter((s) => new Date(s.snoozedUntil).getTime() > now.getTime()).map((s) => [s.opportunityId, s]),
  );
  const sections = BASE_ORDER.flatMap((rule): ExceptionSectionView[] => {
    const setting = rules[rule];
    const count = countFor(rule, data);
    if (!setting.enabled || count === null) return [];
    const rows = DEAL_ROWS[rule]?.(data) ?? [];
    const snoozed: SnoozedItem[] =
      setting.severity === 'critical'
        ? []
        : rows.flatMap((row) => {
            const s = inForce.get(row.id);
            return s ? [{ ...s, title: row.title }] : [];
          });
    snoozed.sort((a, b) => a.snoozedUntil.localeCompare(b.snoozedUntil));
    return [
      {
        rule,
        severity: setting.severity,
        threshold: setting.threshold,
        unit: RULE_DEFINITIONS[rule].unit,
        count: count - snoozed.length,
        snoozed,
      },
    ];
  });
  // Array.prototype.sort is stable: equal severities keep BASE_ORDER.
  sections.sort((a, b) => rank(a.severity) - rank(b.severity));
  return { sections };
}
