import type { SupabaseClient } from '@supabase/supabase-js';
import { DomainError } from '@/lib/errors';
import type { BrokerRow } from './broker-table';
import type { DateSpan } from './periods';
import type { FunnelRow, PortfolioHealth, WorkloadRow, FunnelStepKey, KpiRow, SourceRow, WonMonthRow } from './types';

type Raw = Record<string, unknown>;

const num = (value: unknown): number => Number(value ?? 0);
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/**
 * One RPC per report block (AD-083). The functions filter by the caller's agency and force the
 * broker scope for a broker; `broker` only narrows an owner's or manager's view.
 */
export class ReportRepository {
  constructor(private readonly db: SupabaseClient) {}

  private async call(fn: string, args: Record<string, unknown>): Promise<Raw[]> {
    const { data, error } = await this.db.rpc(fn, args);
    if (error) throw new DomainError('errors.loadFailed', `Failed to load ${fn}: ${error.message}`);
    return (data ?? []) as Raw[];
  }

  async kpis(span: DateSpan, broker: string | null): Promise<KpiRow> {
    const [row] = await this.call('report_kpis', { p_from: span.from, p_to: span.to, p_broker: broker });
    return {
      wonCount: num(row?.won_count),
      wonValue: num(row?.won_value),
      wonWithoutValue: num(row?.won_without_value),
      newInquiries: num(row?.new_inquiries),
      viewingsDone: num(row?.viewings_done),
      medianSpeedSeconds: numOrNull(row?.median_speed_seconds),
      uncontacted: num(row?.uncontacted),
    };
  }

  async wonByMonth(months: number, broker: string | null, today: string): Promise<WonMonthRow[]> {
    const rows = await this.call('report_won_by_month', { p_months: months, p_broker: broker, p_today: today });
    return rows.map((r) => ({
      month: String(r.month),
      wonCount: num(r.won_count),
      wonValue: num(r.won_value),
      wonWithoutValue: num(r.won_without_value),
    }));
  }

  async funnel(span: DateSpan, broker: string | null): Promise<FunnelRow[]> {
    const rows = await this.call('report_funnel', { p_from: span.from, p_to: span.to, p_broker: broker });
    return rows.map((r) => ({ step: r.step as FunnelStepKey, stepOrder: num(r.step_order), deals: num(r.deals) }));
  }

  async sources(span: DateSpan, broker: string | null): Promise<SourceRow[]> {
    const rows = await this.call('report_sources', { p_from: span.from, p_to: span.to, p_broker: broker });
    return rows.map((r) => ({
      sourceId: (r.source_id as string | null) ?? null,
      sourceName: (r.source_name as string | null) ?? null,
      inquiries: num(r.inquiries),
      becameDeal: num(r.became_deal),
    }));
  }

  /** The agency-local `today` makes the 60-day line match the list the row links to. */
  async portfolioHealth(today: string): Promise<PortfolioHealth> {
    const [row] = await this.call('report_portfolio_health', { p_today: today });
    return {
      onMarket60: num(row?.on_market_60),
      unownedProperties: numOrNull(row?.unowned_properties),
      unownedContacts: numOrNull(row?.unowned_contacts),
    };
  }

  /** One row per active member (a broker: their own), most overdue first. */
  async workloadToday(): Promise<WorkloadRow[]> {
    const rows = await this.call('report_workload_today', {});
    return rows.map((r) => ({
      memberId: String(r.member_id),
      name: String(r.display_name ?? ''),
      dueToday: num(r.due_today),
      overdue: num(r.overdue),
      noNextAction: num(r.no_next_action),
    }));
  }

  /** Total row first, then one row per member the caller may see (a broker: their own). */
  async brokerTable(span: DateSpan): Promise<BrokerRow[]> {
    const rows = await this.call('report_broker_table', { p_from: span.from, p_to: span.to });
    return rows.map((r) => ({
      memberId: (r.member_id as string | null) ?? null,
      isTotal: r.is_total === true,
      name: (r.display_name as string | null) ?? null,
      wonCount: num(r.won_count),
      wonValue: num(r.won_value),
      wonWithoutValue: num(r.won_without_value),
      lostCount: num(r.lost_count),
      newDeals: num(r.new_deals),
      calls: num(r.calls),
      viewingsDone: num(r.viewings_done),
      medianSpeedSeconds: numOrNull(r.median_speed_seconds),
      winRate: numOrNull(r.win_rate),
    }));
  }
}
