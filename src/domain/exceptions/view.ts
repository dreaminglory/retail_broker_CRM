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

/** What an Exceptions row is about: the chips (spec rule 14). */
export const EXCEPTION_KINDS = ['deal', 'inquiry', 'task', 'property'] as const;
export type ExceptionKind = (typeof EXCEPTION_KINDS)[number];

/** `?kind=`, `?mine=1` (spec rules 14, 15). */
export type ExceptionFilters = {
  kind?: ExceptionKind | null;
  /** "Само моите": only the rows whose responsible member is `userId`. */
  mine?: boolean;
  userId?: string;
  /** The by-broker panel's row: a member's id, or `none` for "Без отговорник" (spec rule 16). */
  broker?: string | null;
};

/** `?broker=none`: the rows with no responsible member. */
export const NO_OWNER = 'none';

/** One by-broker panel row (spec rule 16); `name` null is "Без отговорник". */
export type BrokerRow = { id: string; name: string | null; deactivated: boolean; count: number };

/** The four tiles (spec rule 13): open rows after "Само моите", snoozed rows apart. */
export type ExceptionTiles = {
  /** Rows in critical sections. */
  critical: number;
  /** All open rows. */
  open: number;
  /** Rules with at least one open row ("по N правила"). */
  openRules: number;
  /** Snoozed deal rows, and the latest moment one comes back. */
  snoozed: number;
  snoozedLatest: string | null;
  /** The oldest open row with a date (owner-deactivated rows have none); label null = nameless caller. */
  oldest: { kind: ExceptionKind; label: string | null; days: number } | null;
};

export type ExceptionsView = {
  /** Enabled rules, critical first, then attention, then info; ties keep today's order. */
  sections: ExceptionSectionView[];
  /** The rows to render: the repository's data after the filters. */
  data: ExceptionData;
  tiles: ExceptionTiles;
  /** Open rows per kind after "Само моите" and the broker; `all` is their sum (spec rule 14). */
  chips: Record<'all' | ExceptionKind, number>;
  /** Members with open rows after "Само моите", most first, "Без отговорник" last. */
  byBroker: BrokerRow[];
  /** The selected panel row, or null when none (or an unknown one) is selected. */
  broker: string | null;
};

/** The order Exceptions had before rules existed; severity sorts first. */
const BASE_ORDER: readonly RuleKey[] = [
  'unassigned_inquiry',
  'owner_deactivated',
  'deposit_no_contract',
  'overdue_tasks',
  'deal_no_next_action',
  'deal_stale',
  'mandate_expiring',
];

/** The kind of each rule's rows; owner-deactivated rows carry their own. */
const RULE_KIND: Partial<Record<RuleKey, ExceptionKind>> = {
  unassigned_inquiry: 'inquiry',
  overdue_tasks: 'task',
  deal_no_next_action: 'deal',
  deal_stale: 'deal',
  mandate_expiring: 'property',
  deposit_no_contract: 'deal',
};

const DEAL_ROWS: Partial<Record<RuleKey, (data: ExceptionData) => { id: string; title: string }[]>> = {
  deal_no_next_action: (data) => data.atRiskOpportunities,
  deal_stale: (data) => data.staleOpportunities,
};

const DAY_MS = 86_400_000;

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
    case 'mandate_expiring':
      return data.expiringMandates.length;
    case 'deposit_no_contract':
      return data.depositsWithoutContract.length;
  }
}

/** Keeps the rows whose responsible member passes `keep`; an unassigned inquiry has none (null). */
export function filterByOwner(data: ExceptionData, keep: (owner: string | null) => boolean): ExceptionData {
  const items = data.ownerDeactivated?.items.filter((item) => keep(item.owner_id)) ?? [];
  return {
    ...data,
    unassignedInquiries: data.unassignedInquiries.filter(() => keep(null)),
    overdueTasksByBroker: data.overdueTasksByBroker.filter((b) => keep(b.broker_id)),
    atRiskOpportunities: data.atRiskOpportunities.filter((d) => keep(d.assigned_to)),
    staleOpportunities: data.staleOpportunities.filter((d) => keep(d.assigned_to)),
    ownerDeactivated: data.ownerDeactivated && items.length > 0 ? { ...data.ownerDeactivated, items } : null,
    expiringMandates: data.expiringMandates.filter((m) => keep(m.assigned_to)),
    depositsWithoutContract: data.depositsWithoutContract.filter((d) => keep(d.assigned_to)),
  };
}

function filterByKind(data: ExceptionData, kind: ExceptionKind): ExceptionData {
  const items = data.ownerDeactivated?.items.filter((item) => item.kind === kind) ?? [];
  return {
    ...data,
    unassignedInquiries: kind === 'inquiry' ? data.unassignedInquiries : [],
    overdueTasksByBroker: kind === 'task' ? data.overdueTasksByBroker : [],
    atRiskOpportunities: kind === 'deal' ? data.atRiskOpportunities : [],
    staleOpportunities: kind === 'deal' ? data.staleOpportunities : [],
    ownerDeactivated: data.ownerDeactivated && items.length > 0 ? { ...data.ownerDeactivated, items } : null,
    expiringMandates: kind === 'property' ? data.expiringMandates : [],
    depositsWithoutContract: kind === 'deal' ? data.depositsWithoutContract : [],
  };
}

export type OpenRow = {
  kind: ExceptionKind;
  owner: string | null;
  ownerName: string | null;
  /** The owner is a deactivated member (owner-deactivated rows). */
  ownerGone?: boolean;
  label: string | null;
  since: string | null;
};

/**
 * Every open row (spec rule 13): a deal, an inquiry, a property, a task, or one broker's overdue
 * count; snoozed deals left out. `since` is when it went wrong, null when not known.
 */
export function openRows(data: ExceptionData, snoozedIds: ReadonlySet<string>): OpenRow[] {
  return [
    ...data.unassignedInquiries.map((i) => ({
      kind: 'inquiry' as const, owner: null, ownerName: null, label: i.caller_name, since: i.received_at,
    })),
    ...(data.ownerDeactivated?.items ?? []).map((i) => ({
      kind: i.kind, owner: i.owner_id, ownerName: i.owner_name, ownerGone: true, label: i.label, since: null,
    })),
    ...data.overdueTasksByBroker.map((b) => ({
      kind: 'task' as const,
      owner: b.broker_id,
      ownerName: b.broker_name,
      label: b.broker_name,
      since: b.most_overdue_task?.due_at ?? null,
    })),
    ...data.atRiskOpportunities
      .filter((d) => !snoozedIds.has(d.id))
      // Its last change, not its creation: an old deal that lost its task yesterday is not old work.
      .map((d) => ({ kind: 'deal' as const, owner: d.assigned_to, ownerName: d.assigned_to_name, label: d.title, since: d.updated_at })),
    ...data.staleOpportunities
      .filter((d) => !snoozedIds.has(d.id))
      .map((d) => ({ kind: 'deal' as const, owner: d.assigned_to, ownerName: d.assigned_to_name, label: d.title, since: d.updated_at })),
    // A deposit went wrong on its paid date; a mandate's expiry is ahead, so it has no age.
    ...data.depositsWithoutContract.map((d) => ({
      kind: 'deal' as const, owner: d.assigned_to, ownerName: d.assigned_to_name, label: d.title, since: d.deposit_paid_on,
    })),
    ...data.expiringMandates.map((m) => ({
      kind: 'property' as const, owner: m.assigned_to, ownerName: m.assigned_to_name, label: `#${m.property_code}`, since: null,
    })),
  ];
}

/** The by-broker panel (spec rule 16): members with rows, most first (ties by name), no owner last. */
function brokerRows(rows: readonly OpenRow[]): BrokerRow[] {
  const byId = new Map<string, BrokerRow>();
  for (const row of rows) {
    const id = row.owner ?? NO_OWNER;
    const entry = byId.get(id) ?? { id, name: row.owner ? row.ownerName : null, deactivated: false, count: 0 };
    entry.count++;
    if (row.ownerGone) entry.deactivated = true;
    if (entry.name === null && row.owner) entry.name = row.ownerName;
    byId.set(id, entry);
  }
  const members = [...byId.values()].filter((b) => b.id !== NO_OWNER);
  members.sort((a, b) => b.count - a.count || (a.name ?? '').localeCompare(b.name ?? ''));
  const none = byId.get(NO_OWNER);
  return none ? [...members, none] : members;
}

const ownerKey = (owner: string | null) => owner ?? NO_OWNER;

/** A section's open rows; "Overdue tasks" is one row per broker, not its task count. */
function rowCount(section: ExceptionSectionView, data: ExceptionData): number {
  return section.rule === 'overdue_tasks' ? data.overdueTasksByBroker.length : section.count;
}

function tilesFor(data: ExceptionData, sections: readonly ExceptionSectionView[], rows: readonly OpenRow[], now: Date): ExceptionTiles {
  const snoozed = sections.flatMap((s) => s.snoozed);
  const oldest = rows.filter((row) => row.since).sort((a, b) => a.since!.localeCompare(b.since!))[0];
  return {
    critical: sections.filter((s) => s.severity === 'critical').reduce((sum, s) => sum + rowCount(s, data), 0),
    open: rows.length,
    openRules: sections.filter((s) => rowCount(s, data) > 0).length,
    snoozed: snoozed.length,
    snoozedLatest: snoozed.reduce<string | null>((latest, s) => (latest === null || s.snoozedUntil > latest ? s.snoozedUntil : latest), null),
    oldest: oldest
      ? { kind: oldest.kind, label: oldest.label, days: Math.max(0, Math.floor((now.getTime() - new Date(oldest.since!).getTime()) / DAY_MS)) }
      : null,
  };
}

/**
 * The Exceptions view model (plan answer 1): the repository has already applied the thresholds;
 * this drops the rules that are off, orders the rest by severity and moves snoozed deal rows into
 * their section's "Отложени" list. A snooze is per deal (one open at a time), so it applies to
 * whichever deal section holds the deal now; it lapses at `snoozedUntil` and never applies on a
 * critical rule (AD-071). "Само моите" narrows everything; the kind chip narrows the sections
 * only, so the tiles and the chips' own counts stay whole. Pure, so it is tested without a database.
 */
export function buildExceptionsView(
  data: ExceptionData,
  rules: ResolvedRules,
  snoozes: readonly ActiveSnooze[] = [],
  now: Date = new Date(),
  filters: ExceptionFilters = {},
): ExceptionsView {
  const snoozedIn = (sections: readonly ExceptionSectionView[]) => new Set(sections.flatMap((s) => s.snoozed.map((x) => x.opportunityId)));

  // "Само моите" first: the panel follows it (rule 15).
  const mine = filters.mine && filters.userId ? filters.userId : null;
  const ownData = mine ? filterByOwner(data, (owner) => owner === mine) : data;
  const byBroker = brokerRows(openRows(ownData, snoozedIn(buildSections(ownData, rules, snoozes, now))));

  // Then the panel's row; one that is not in the panel shows all.
  const broker = filters.broker && byBroker.some((b) => b.id === filters.broker) ? filters.broker : null;
  const base = broker ? filterByOwner(ownData, (owner) => ownerKey(owner) === broker) : ownData;
  const all = buildSections(base, rules, snoozes, now);
  const rows = openRows(base, snoozedIn(all));
  const tiles = tilesFor(base, all, rows, now);
  const chips = { all: rows.length, deal: 0, inquiry: 0, task: 0, property: 0 };
  for (const row of rows) chips[row.kind]++;

  const kind = filters.kind ?? null;
  if (kind === null) return { sections: all, data: base, tiles, chips, byBroker, broker };
  const shown = filterByKind(base, kind);
  // Owner deactivated has no kind of its own: it stays while it holds a row of this kind.
  const sections = buildSections(shown, rules, snoozes, now).filter((s) => (RULE_KIND[s.rule] ?? kind) === kind);
  return { sections, data: shown, tiles, chips, byBroker, broker };
}

function buildSections(
  data: ExceptionData,
  rules: ResolvedRules,
  snoozes: readonly ActiveSnooze[],
  now: Date,
): ExceptionSectionView[] {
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
  return sections;
}
