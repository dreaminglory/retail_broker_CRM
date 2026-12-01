/**
 * Exception rules (AD-070, spec work-views "Rule settings"). The defaults live here and nowhere
 * else: an agency with no saved row for a rule gets the rule's default. `exception_rules` rows
 * (Task 7) override them per agency.
 */

export const RULE_KEYS = [
  'unassigned_inquiry',
  'deal_no_next_action',
  'deal_stale',
  'overdue_tasks',
  'owner_deactivated',
  'mandate_expiring',
  'deposit_no_contract',
] as const;

export type RuleKey = (typeof RULE_KEYS)[number];

export const SEVERITIES = ['critical', 'attention', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** What a rule's threshold counts; `null` for a rule that fires at once and has no threshold. */
export type RuleUnit = 'minutes' | 'days' | null;

export type RuleDefinition = {
  key: RuleKey;
  unit: RuleUnit;
  /** Stored as 0 when the rule has no threshold. */
  defaultThreshold: number;
  min: number;
  max: number;
  defaultSeverity: Severity;
  /** `owner_deactivated` is AD-068's safety net and is always on. */
  canDisable: boolean;
};

export const RULE_DEFINITIONS: Record<RuleKey, RuleDefinition> = {
  unassigned_inquiry: {
    key: 'unassigned_inquiry',
    unit: 'minutes',
    defaultThreshold: 15, // founder decision 2
    min: 0,
    max: 1440,
    defaultSeverity: 'critical',
    canDisable: true,
  },
  deal_no_next_action: {
    key: 'deal_no_next_action',
    unit: null,
    defaultThreshold: 0,
    min: 0,
    max: 0,
    defaultSeverity: 'attention',
    canDisable: true,
  },
  deal_stale: {
    key: 'deal_stale',
    unit: 'days',
    defaultThreshold: 7,
    min: 1,
    max: 90,
    defaultSeverity: 'attention',
    canDisable: true,
  },
  overdue_tasks: {
    key: 'overdue_tasks',
    unit: 'days',
    defaultThreshold: 0,
    min: 0,
    max: 30,
    defaultSeverity: 'attention',
    canDisable: true,
  },
  owner_deactivated: {
    key: 'owner_deactivated',
    unit: null,
    defaultThreshold: 0,
    min: 0,
    max: 0,
    defaultSeverity: 'critical',
    canDisable: false,
  },
  // property-deals (FR-MGR-09): open exclusive mandates expiring within N agency days.
  mandate_expiring: {
    key: 'mandate_expiring',
    unit: 'days',
    defaultThreshold: 14,
    min: 1,
    max: 60,
    defaultSeverity: 'attention',
    canDisable: true,
  },
  // property-deals (FR-MGR-10): a deposit paid N or more agency days ago with no preliminary contract.
  deposit_no_contract: {
    key: 'deposit_no_contract',
    unit: 'days',
    defaultThreshold: 7,
    min: 1,
    max: 60,
    defaultSeverity: 'critical',
    canDisable: true,
  },
};

/** A saved `exception_rules` row, as read. */
export type ExceptionRuleRow = {
  rule_key: string;
  enabled: boolean;
  threshold: number;
  severity: string;
  updated_by: string | null;
  updated_at: string | null;
};

/** A rule in force for an agency: its saved row, or its default. */
export type ExceptionRule = {
  key: RuleKey;
  enabled: boolean;
  threshold: number;
  severity: Severity;
  /** Null when the rule is at its default (no saved row). */
  updatedBy: string | null;
  updatedAt: string | null;
};

export type ResolvedRules = Record<RuleKey, ExceptionRule>;

function isRuleKey(value: string): value is RuleKey {
  return (RULE_KEYS as readonly string[]).includes(value);
}

function isSeverity(value: string): value is Severity {
  return (SEVERITIES as readonly string[]).includes(value);
}

/**
 * The rules in force: each saved row over its default. A missing row, an unknown key, an
 * out-of-range threshold or an unknown severity falls back to the default for that part, and
 * `owner_deactivated` is always enabled.
 */
export function resolveRules(rows: readonly ExceptionRuleRow[]): ResolvedRules {
  const saved = new Map(rows.filter((row) => isRuleKey(row.rule_key)).map((row) => [row.rule_key as RuleKey, row]));

  return Object.fromEntries(
    RULE_KEYS.map((key) => {
      const definition = RULE_DEFINITIONS[key];
      const row = saved.get(key);
      const threshold =
        row && Number.isInteger(row.threshold) && row.threshold >= definition.min && row.threshold <= definition.max
          ? row.threshold
          : definition.defaultThreshold;
      const rule: ExceptionRule = {
        key,
        enabled: definition.canDisable ? (row?.enabled ?? true) : true,
        threshold,
        severity: row && isSeverity(row.severity) ? row.severity : definition.defaultSeverity,
        updatedBy: row?.updated_by ?? null,
        updatedAt: row?.updated_at ?? null,
      };
      return [key, rule];
    }),
  ) as ResolvedRules;
}
