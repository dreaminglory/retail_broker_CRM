import { DomainError } from '@/lib/errors';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ProfileRepository } from '@/domain/profiles/repository';
import type { Profile } from '@/domain/profiles/types';
import { addDaysToKey, agencyDateKey, getStaleThreshold } from '@/lib/time/agency-day';
import type { ResolvedRules } from './rules';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/**
 * The rules' thresholds as time bounds, so each section narrows in its query (plan answer 1).
 * Null skips the section's query: the rule is off. Stale counts agency days (as before); the
 * inquiry and task thresholds count elapsed time.
 */
export function exceptionWindows(rules: ResolvedRules, timezone: string, now: Date) {
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const today = agencyDateKey(timezone, now);
  return {
    // Date columns: agency calendar days either side of today (property-deals FR-MGR-09, FR-MGR-10).
    mandatesExpiringOnOrBefore: rules.mandate_expiring.enabled ? addDaysToKey(today, rules.mandate_expiring.threshold) : null,
    depositsPaidOnOrBefore: rules.deposit_no_contract.enabled ? addDaysToKey(today, -rules.deposit_no_contract.threshold) : null,
    inquiriesReceivedBefore: rules.unassigned_inquiry.enabled ? before(rules.unassigned_inquiry.threshold * MINUTE_MS) : null,
    tasksDueBefore: rules.overdue_tasks.enabled ? before(rules.overdue_tasks.threshold * DAY_MS) : null,
    // getStaleThreshold returns an offset ISO string; normalised to UTC like the other bounds.
    staleBefore: rules.deal_stale.enabled ? new Date(getStaleThreshold(timezone, rules.deal_stale.threshold, now)).toISOString() : null,
  };
}

/**
 * Active deals with no next action, split between "Deal without next step" and "Stale deal" by
 * the stale threshold. With "Stale deal" off all of them are without a next step; with
 * "Deal without next step" off only the stale ones show (spec work-views, rule settings table).
 */
export function splitDealsByRules<T extends { updated_at: string }>(
  deals: readonly T[],
  rules: ResolvedRules,
  timezone: string,
  now: Date,
): { atRisk: T[]; stale: T[] } {
  const { staleBefore } = exceptionWindows(rules, timezone, now);
  const atRisk: T[] = [];
  const stale: T[] = [];
  for (const deal of deals) {
    if (staleBefore !== null && new Date(deal.updated_at).getTime() < new Date(staleBefore).getTime()) stale.push(deal);
    else if (rules.deal_no_next_action.enabled) atRisk.push(deal);
  }
  return { atRisk, stale };
}

export interface UnassignedInquiry {
  id: string;
  caller_name: string | null;
  subject: string | null;
  received_at: string;
  source_description: string | null;
}

export interface OverdueTasksByBroker {
  broker_id: string;
  broker_name: string;
  overdue_count: number;
  most_overdue_task: {
    id: string;
    title: string;
    due_at: string;
  } | null;
}

export interface StaleOpportunity {
  id: string;
  title: string;
  stage_name: string;
  updated_at: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
}

export interface AtRiskOpportunity {
  id: string;
  title: string;
  stage_name: string;
  created_at: string;
  /** The last change: how long it has gone without a next step, for the oldest tile. */
  updated_at: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
}

export interface WorkloadDistribution {
  broker_id: string;
  broker_name: string;
  active_opportunities: number;
  pending_tasks: number;
}

/** What a left-behind task hangs on, for its link; null for a task on nothing. */
export type OwnerDeactivatedTaskLink = { kind: 'deal' | 'inquiry' | 'property' | 'contact'; id: string } | null;

/** Open work still assigned to a deactivated member (spec data-history rule 12). */
export interface OwnerDeactivatedItem {
  kind: 'deal' | 'inquiry' | 'property' | 'task';
  id: string;
  /** Deal title, inquiry caller (name, else phone), property code or task title; null for a nameless caller. */
  label: string | null;
  owner_id: string;
  owner_name: string;
  /** Tasks only: the record the task is on. */
  task_link?: OwnerDeactivatedTaskLink;
}

export interface OwnerDeactivated {
  /** Never empty: the section is null when nothing is left. */
  items: OwnerDeactivatedItem[];
  /** All their pending tasks, in the header. Tasks on a listed deal, inquiry or property move with it (AD-068); the rest are rows of their own. */
  pendingTasks: number;
}

type PendingTaskRow = {
  id: string;
  title: string;
  assigned_to: string;
  opportunity_id: string | null;
  inquiry_id: string | null;
  property_id: string | null;
  contact_id: string | null;
};

/**
 * The pending tasks that don't move with any listed item: the tasks trigger only moves a task on
 * a deal, inquiry or property that is reassigned away from the task's own (deactivated) assignee.
 */
export function leftBehindTasks(
  tasks: PendingTaskRow[],
  owners: { deals: Map<string, string>; inquiries: Map<string, string>; properties: Map<string, string> },
): PendingTaskRow[] {
  const follows = (owner: Map<string, string>, id: string | null, assignee: string) =>
    id !== null && owner.get(id) === assignee;
  return tasks.filter(
    (task) =>
      !follows(owners.deals, task.opportunity_id, task.assigned_to) &&
      !follows(owners.inquiries, task.inquiry_id, task.assigned_to) &&
      !follows(owners.properties, task.property_id, task.assigned_to),
  );
}

function taskLink(task: PendingTaskRow): OwnerDeactivatedTaskLink {
  if (task.opportunity_id) return { kind: 'deal', id: task.opportunity_id };
  if (task.inquiry_id) return { kind: 'inquiry', id: task.inquiry_id };
  if (task.property_id) return { kind: 'property', id: task.property_id };
  if (task.contact_id) return { kind: 'contact', id: task.contact_id };
  return null;
}

/** "Изтичащ ексклузивен договор" (FR-MGR-09): an open exclusive mandate, on the property's broker. */
export interface ExpiringMandate {
  id: string;
  property_id: string;
  property_code: string;
  /** `YYYY-MM-DD`; may already have passed while the mandate is still open. */
  expires_on: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
}

/** "Капаро без договор" (FR-MGR-10): an accepted offer's deposit with no contract date, on the deal's owner. */
export interface DepositWithoutContract {
  offer_id: string;
  opportunity_id: string;
  title: string;
  deposit_amount: number;
  /** `YYYY-MM-DD`. */
  deposit_paid_on: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
}

export interface ExceptionData {
  unassignedInquiries: UnassignedInquiry[];
  overdueTasksByBroker: OverdueTasksByBroker[];
  atRiskOpportunities: AtRiskOpportunity[];
  staleOpportunities: StaleOpportunity[];
  workloadDistribution: WorkloadDistribution[];
  /** Null when the agency has no deactivated member: the section and its queries are skipped. */
  ownerDeactivated: OwnerDeactivated | null;
  /** Soonest expiry first; empty when the rule is off. */
  expiringMandates: ExpiringMandate[];
  /** Oldest deposit first; empty when the rule is off. */
  depositsWithoutContract: DepositWithoutContract[];
}

export class ExceptionsRepository {
  private readonly profileRepo: ProfileRepository;

  constructor(private readonly db: SupabaseClient) {
    this.profileRepo = new ProfileRepository(db);
  }

  /**
   * The Exceptions sections under the agency's rules (AD-070): a rule that is off skips its
   * query, thresholds narrow the rows. Severity and order are the view's (`buildExceptionsView`).
   * "Owner deactivated" is always on; Workload is information, not a rule.
   */
  async getDashboardData(
    agencyId: string,
    timezone: string,
    rules: ResolvedRules,
    now: Date = new Date(),
  ): Promise<ExceptionData> {
    const windows = exceptionWindows(rules, timezone, now);

    // 1. Unassigned inquiries (status = 'new', assigned_to IS NULL) waiting over the threshold.
    let unassignedInquiriesData: UnassignedInquiry[] = [];
    if (windows.inquiriesReceivedBefore !== null) {
      const { data, error: err1 } = await this.db
        .from('inquiries')
        .select('id, caller_name, subject, received_at, source_description')
        .eq('agency_id', agencyId)
        .eq('status', 'new')
        .is('assigned_to', null)
        .lt('received_at', windows.inquiriesReceivedBefore)
        .order('received_at', { ascending: true });
      if (err1) throw new DomainError('errors.loadFailed', `Failed to fetch unassigned inquiries: ${err1.message}`);
      unassignedInquiriesData = data ?? [];
    }

    // 2. Overdue tasks over the threshold, grouped by broker.
    let overdueTasksData: { id: string; title: string; due_at: string; assigned_to: string | null }[] = [];
    if (windows.tasksDueBefore !== null) {
      const { data, error: err2 } = await this.db
        .from('tasks')
        .select('id, title, due_at, assigned_to')
        .eq('agency_id', agencyId)
        .eq('status', 'pending')
        .lt('due_at', windows.tasksDueBefore)
        .not('assigned_to', 'is', null)
        .order('due_at', { ascending: true });
      if (err2) throw new DomainError('errors.loadFailed', `Failed to fetch overdue tasks: ${err2.message}`);
      overdueTasksData = data ?? [];
    }

    const brokerTasksMap = new Map<string, OverdueTasksByBroker>();
    for (const task of overdueTasksData) {
      const brokerId = task.assigned_to!;
      if (!brokerTasksMap.has(brokerId)) {
        brokerTasksMap.set(brokerId, {
          broker_id: brokerId,
          broker_name: brokerId, // resolved below after profiles batch lookup
          overdue_count: 0,
          most_overdue_task: {
            id: task.id,
            title: task.title,
            due_at: task.due_at,
          },
        });
      }
      brokerTasksMap.get(brokerId)!.overdue_count++;
    }
    const overdueTasksByBroker = Array.from(brokerTasksMap.values());

    // 3 & 4. Active deals with no next action (next_action_at IS NULL), split by the stale rule.
    type DealRow = { id: string; title: string; updated_at: string; created_at: string; assigned_to: string | null; stages: unknown };
    let oppsData: DealRow[] = [];
    if (rules.deal_no_next_action.enabled || rules.deal_stale.enabled) {
      const { data, error: err3 } = await this.db
        .from('opportunities')
        .select('id, title, updated_at, created_at, assigned_to, stages!inner(name)')
        .eq('agency_id', agencyId)
        .eq('status', 'active')
        .is('next_action_at', null);
      if (err3) throw new DomainError('errors.loadFailed', `Failed to fetch active opportunities without next actions: ${err3.message}`);
      oppsData = (data ?? []) as DealRow[];
    }

    const split = splitDealsByRules(oppsData, rules, timezone, now);
    const stageName = (opp: DealRow) => (opp.stages as { name?: string } | null)?.name ?? 'Unknown';
    // Names are resolved below in the profiles batch lookup.
    const atRiskOpportunities: AtRiskOpportunity[] = split.atRisk.map((opp) => ({
      id: opp.id,
      title: opp.title,
      stage_name: stageName(opp),
      created_at: opp.created_at,
      updated_at: opp.updated_at,
      assigned_to: opp.assigned_to,
      assigned_to_name: null,
    }));
    const staleOpportunities: StaleOpportunity[] = split.stale.map((opp) => ({
      id: opp.id,
      title: opp.title,
      stage_name: stageName(opp),
      updated_at: opp.updated_at,
      assigned_to: opp.assigned_to,
      assigned_to_name: null,
    }));

    // Sort
    atRiskOpportunities.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    staleOpportunities.sort((a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime());

    // 6 & 7. The property-deal rules: one query each on its partial index, skipped when off.
    const [expiringMandates, depositsWithoutContract] = await Promise.all([
      this.getExpiringMandates(agencyId, windows.mandatesExpiringOnOrBefore),
      this.getDepositsWithoutContract(agencyId, windows.depositsPaidOnOrBefore),
    ]);

    // 5. Workload Distribution
    const workloadMap = new Map<string, { active_opportunities: number; pending_tasks: number }>();
    
    // Active Opps count
    const { data: allActiveOpps, error: err4 } = await this.db
      .from('opportunities')
      .select('assigned_to')
      .eq('agency_id', agencyId)
      .eq('status', 'active')
      .not('assigned_to', 'is', null);
      
    if (err4) throw new DomainError('errors.loadFailed', `Failed to fetch active opps for workload: ${err4.message}`);
    
    for (const opp of (allActiveOpps || [])) {
      const brokerId = opp.assigned_to!;
      if (!workloadMap.has(brokerId)) workloadMap.set(brokerId, { active_opportunities: 0, pending_tasks: 0 });
      workloadMap.get(brokerId)!.active_opportunities++;
    }

    // Pending Tasks count
    const { data: allPendingTasks, error: err5 } = await this.db
      .from('tasks')
      .select('assigned_to')
      .eq('agency_id', agencyId)
      .eq('status', 'pending')
      .not('assigned_to', 'is', null);
      
    if (err5) throw new DomainError('errors.loadFailed', `Failed to fetch pending tasks for workload: ${err5.message}`);
    
    for (const task of (allPendingTasks || [])) {
      const brokerId = task.assigned_to!;
      if (!workloadMap.has(brokerId)) workloadMap.set(brokerId, { active_opportunities: 0, pending_tasks: 0 });
      workloadMap.get(brokerId)!.pending_tasks++;
    }

    const workloadDistribution: WorkloadDistribution[] = Array.from(workloadMap.entries()).map(([broker_id, counts]) => ({
      broker_id,
      broker_name: broker_id, // will be resolved below
      ...counts,
    })).sort((a, b) => (b.active_opportunities + b.pending_tasks) - (a.active_opportunities + a.pending_tasks));

    // Batch-resolve all broker UUIDs in one query
    const allBrokerIds = new Set<string>();
    overdueTasksByBroker.forEach((b) => allBrokerIds.add(b.broker_id));
    atRiskOpportunities.forEach((o) => { if (o.assigned_to) allBrokerIds.add(o.assigned_to); });
    staleOpportunities.forEach((o) => { if (o.assigned_to) allBrokerIds.add(o.assigned_to); });
    workloadDistribution.forEach((w) => allBrokerIds.add(w.broker_id));
    expiringMandates.forEach((m) => { if (m.assigned_to) allBrokerIds.add(m.assigned_to); });
    depositsWithoutContract.forEach((d) => { if (d.assigned_to) allBrokerIds.add(d.assigned_to); });

    const profilesMap = await this.profileRepo.getProfilesByIds(Array.from(allBrokerIds));

    function resolveName(id: string | null, profiles: Map<string, Profile>): string | null {
      if (!id) return null;
      const p = profiles.get(id);
      return p ? (p.display_name || p.email.split('@')[0]) : id.substring(0, 8);
    }

    return {
      unassignedInquiries: unassignedInquiriesData,
      overdueTasksByBroker: overdueTasksByBroker.map((b) => ({
        ...b,
        broker_name: resolveName(b.broker_id, profilesMap) ?? b.broker_id,
      })),
      atRiskOpportunities: atRiskOpportunities.map((o) => ({
        ...o,
        assigned_to_name: resolveName(o.assigned_to, profilesMap),
      })),
      staleOpportunities: staleOpportunities.map((o) => ({
        ...o,
        assigned_to_name: resolveName(o.assigned_to, profilesMap),
      })),
      workloadDistribution: workloadDistribution.map((w) => ({
        ...w,
        broker_name: resolveName(w.broker_id, profilesMap) ?? w.broker_id,
      })),
      ownerDeactivated: await this.getOwnerDeactivated(agencyId),
      expiringMandates: expiringMandates.map((m) => ({ ...m, assigned_to_name: resolveName(m.assigned_to, profilesMap) })),
      depositsWithoutContract: depositsWithoutContract.map((d) => ({ ...d, assigned_to_name: resolveName(d.assigned_to, profilesMap) })),
    };
  }

  /**
   * Open exclusive mandates expiring on or before the bound (FR-MGR-09; idx_mandates_agency_exclusive_open).
   * A non-exclusive mandate never shows (spec founder decision 4). One that has already expired
   * while still open stays listed: it is the most urgent. Names are resolved by the caller.
   */
  private async getExpiringMandates(agencyId: string, onOrBefore: string | null): Promise<ExpiringMandate[]> {
    if (onOrBefore === null) return [];
    const { data, error } = await this.db
      .from('mandates')
      .select('id, property_id, expires_on, property:properties!fk_mandates_property!inner(code, assigned_to)')
      .eq('agency_id', agencyId)
      .eq('kind', 'exclusive')
      .is('ended_on', null)
      .lte('expires_on', onOrBefore)
      .order('expires_on', { ascending: true });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch expiring mandates: ${error.message}`);
    type Row = { id: string; property_id: string; expires_on: string; property: { code: string | number; assigned_to: string | null } | null };
    return ((data ?? []) as unknown as Row[]).map((row) => ({
      id: row.id,
      property_id: row.property_id,
      property_code: String(row.property?.code ?? ''),
      expires_on: row.expires_on,
      assigned_to: row.property?.assigned_to ?? null,
      assigned_to_name: null,
    }));
  }

  /**
   * Deposits paid on or before the bound with no preliminary contract, on active deals
   * (FR-MGR-10; idx_offers_agency_deposit_no_contract). Only an accepted offer holds a deposit
   * (offers_deposit_when_accepted). Names are resolved by the caller.
   */
  private async getDepositsWithoutContract(agencyId: string, onOrBefore: string | null): Promise<DepositWithoutContract[]> {
    if (onOrBefore === null) return [];
    const { data, error } = await this.db
      .from('offers')
      .select('id, opportunity_id, deposit_amount, deposit_paid_on, deal:opportunities!fk_offers_opportunity!inner(title, assigned_to, status)')
      .eq('agency_id', agencyId)
      .not('deposit_amount', 'is', null)
      .is('preliminary_contract_on', null)
      .lte('deposit_paid_on', onOrBefore)
      .eq('deal.status', 'active')
      .order('deposit_paid_on', { ascending: true });
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch deposits without a contract: ${error.message}`);
    type Row = {
      id: string;
      opportunity_id: string;
      deposit_amount: number | string;
      deposit_paid_on: string;
      deal: { title: string; assigned_to: string | null } | null;
    };
    return ((data ?? []) as unknown as Row[]).map((row) => ({
      offer_id: row.id,
      opportunity_id: row.opportunity_id,
      title: row.deal?.title ?? '',
      deposit_amount: Number(row.deposit_amount),
      deposit_paid_on: row.deposit_paid_on,
      assigned_to: row.deal?.assigned_to ?? null,
      assigned_to_name: null,
    }));
  }

  /**
   * Open deals, new/contacted inquiries and active properties still assigned to a deactivated
   * member, plus their pending tasks (FR-TEM-10); tasks that won't move with a listed row are rows
   * themselves. Also catches members deactivated before the handover existed. One membership
   * query when nobody is deactivated (plan answer 3); null when nothing is left.
   */
  private async getOwnerDeactivated(agencyId: string): Promise<OwnerDeactivated | null> {
    const { data: memberships, error } = await this.db
      .from('agency_memberships')
      .select('user_id')
      .eq('agency_id', agencyId)
      .eq('status', 'deactivated');
    if (error) throw new DomainError('errors.loadFailed', `Failed to fetch deactivated members: ${error.message}`);

    const ids = (memberships ?? []).map((m) => m.user_id as string);
    if (ids.length === 0) return null;

    const [deals, inquiries, properties, tasks] = await Promise.all([
      this.db.from('opportunities').select('id, title, assigned_to')
        .eq('agency_id', agencyId).eq('status', 'active').in('assigned_to', ids).order('created_at'),
      this.db.from('inquiries').select('id, caller_name, caller_phone, assigned_to')
        .eq('agency_id', agencyId).in('status', ['new', 'contacted']).in('assigned_to', ids).order('received_at'),
      this.db.from('properties').select('id, code, assigned_to')
        .eq('agency_id', agencyId).eq('status', 'active').in('assigned_to', ids).order('code'),
      this.db.from('tasks').select('id, title, assigned_to, opportunity_id, inquiry_id, property_id, contact_id')
        .eq('agency_id', agencyId).eq('status', 'pending').in('assigned_to', ids).order('due_at'),
    ]);
    const failed = deals.error ?? inquiries.error ?? properties.error ?? tasks.error;
    if (failed) throw new DomainError('errors.loadFailed', `Failed to fetch deactivated owners' work: ${failed.message}`);

    const owners = <T extends { id: string; assigned_to: string }>(rows: T[] | null) =>
      new Map((rows ?? []).map((row) => [row.id, row.assigned_to]));
    const pendingTasks = (tasks.data ?? []) as PendingTaskRow[];
    const leftBehind = leftBehindTasks(pendingTasks, {
      deals: owners(deals.data),
      inquiries: owners(inquiries.data),
      properties: owners(properties.data),
    });
    if (!deals.data?.length && !inquiries.data?.length && !properties.data?.length && leftBehind.length === 0) return null;

    const profiles = await this.profileRepo.getProfilesByIds(ids);
    const name = (id: string) => {
      const p = profiles.get(id);
      return p ? (p.display_name || p.email.split('@')[0]) : id.substring(0, 8);
    };
    const item = (kind: OwnerDeactivatedItem['kind'], id: string, label: string | null, owner: string): OwnerDeactivatedItem =>
      ({ kind, id, label, owner_id: owner, owner_name: name(owner) });

    return {
      items: [
        ...(deals.data ?? []).map((d) => item('deal', d.id, d.title, d.assigned_to)),
        ...(inquiries.data ?? []).map((i) => item('inquiry', i.id, i.caller_name || i.caller_phone || null, i.assigned_to)),
        ...(properties.data ?? []).map((p) => item('property', p.id, `#${p.code}`, p.assigned_to)),
        ...leftBehind.map((task) => ({ ...item('task', task.id, task.title, task.assigned_to), task_link: taskLink(task) })),
      ],
      pendingTasks: pendingTasks.length,
    };
  }
}
