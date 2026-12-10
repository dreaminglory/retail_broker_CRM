import type { SupabaseClient } from '@supabase/supabase-js';
import { sortBrokerRows, type BrokerRow, type BrokerSort, type BrokerTableData } from './broker-table';
import { buildFunnel, buildSources } from './funnel';
import { comparisonSpan, delta, periodSpan, type ReportPeriod } from './periods';
import { ReportRepository } from './repository';
import { DomainError } from '@/lib/errors';
import type { ReportParams } from './validation';
import type { DashboardData, KpiRow, PortfolioHealth, WorkloadRow } from './types';

const MONTHS = 12;

export class ReportService {
  private readonly repo: ReportRepository;

  constructor(db: SupabaseClient) {
    this.repo = new ReportRepository(db);
  }

  /** See `brokerTable` below. `today` is the agency-local day. */
  brokerTable(period: ReportPeriod, sort: BrokerSort, today: string, ownMemberId: string | null) {
    return brokerTable(this.repo, period, sort, today, ownMemberId);
  }

  /** Здраве на портфолиото for the agency-local `today`; see `report_portfolio_health`. */
  portfolioHealth(today: string): Promise<PortfolioHealth> {
    return this.repo.portfolioHealth(today);
  }

  /** Натовареност днес: one row per active member, or the caller's own for a broker. */
  workloadToday(): Promise<WorkloadRow[]> {
    return this.repo.workloadToday();
  }

  /**
   * Табло: the tiles for the period against the same days of the previous one, won by month, the
   * deal funnel and the inquiry sources. `today` is the agency-local day (`agencyDateKey`). The
   * SQL functions take the agency from the caller's session and force a broker's own scope, so
   * `agencyId` is not passed on; it names the tenant the caller is already in.
   */
  async dashboard(_agencyId: string, params: ReportParams, today: string): Promise<DashboardData> {
    const span = periodSpan(params.period, today);
    const comparison = comparisonSpan(params.period, span);
    const broker = params.broker ?? null;

    const [current, previous, wonByMonth, funnelRows, sourceRows] = await Promise.all([
      this.repo.kpis(span, broker),
      this.repo.kpis(comparison, broker),
      this.repo.wonByMonth(MONTHS, broker, today),
      this.repo.funnel(span, broker),
      this.repo.sources(span, broker),
    ]);

    return {
      period: params.period,
      span,
      comparison,
      tiles: tiles(current, previous),
      wonByMonth,
      funnel: buildFunnel(funnelRows),
      sources: buildSources(sourceRows),
    };
  }
}

/**
 * Отчети: the per-broker table for the period, sorted by one column (a sort, not a ranking).
 * `ownMemberId` is set for a broker: the SQL already returns only the total and their row, and
 * the previous period is fetched so each figure can show it beneath (decision 2). An owner or
 * manager gets every active member and no comparison.
 */
async function brokerTable(
  repo: ReportRepository,
  period: ReportPeriod,
  sort: BrokerSort,
  today: string,
  ownMemberId: string | null,
): Promise<{ span: DashboardData['span']; comparison: DashboardData['comparison']; data: BrokerTableData }> {
  const span = periodSpan(period, today);
  const comparison = comparisonSpan(period, span);
  const [current, previousRows] = await Promise.all([
    repo.brokerTable(span),
    ownMemberId ? repo.brokerTable(comparison) : Promise.resolve<BrokerRow[]>([]),
  ]);
  const total = current.find((r) => r.isTotal);
  if (!total) throw new DomainError('errors.loadFailed', 'report_broker_table returned no total row');
  const members = current.filter((r) => !r.isTotal && (!ownMemberId || r.memberId === ownMemberId));
  const previous = ownMemberId
    ? {
        total: previousRows.find((r) => r.isTotal) ?? null,
        byMember: Object.fromEntries(previousRows.filter((r) => r.memberId).map((r) => [r.memberId as string, r])),
      }
    : null;
  return { span, comparison, data: { total, rows: sortBrokerRows(members, sort), previous, sort } };
}

function tiles(c: KpiRow, p: KpiRow): DashboardData['tiles'] {
  return {
    won: { value: c.wonCount, previous: p.wonCount, delta: delta(c.wonCount, p.wonCount, { count: true }) },
    wonValue: {
      value: c.wonValue,
      previous: p.wonValue,
      delta: delta(c.wonValue, p.wonValue),
      withoutValue: c.wonWithoutValue,
    },
    newInquiries: {
      value: c.newInquiries,
      previous: p.newInquiries,
      delta: delta(c.newInquiries, p.newInquiries, { count: true }),
    },
    viewings: {
      value: c.viewingsDone,
      previous: p.viewingsDone,
      delta: delta(c.viewingsDone, p.viewingsDone, { count: true }),
    },
    speed: {
      value: c.medianSpeedSeconds,
      previous: p.medianSpeedSeconds,
      delta: delta(c.medianSpeedSeconds, p.medianSpeedSeconds, { lowerIsBetter: true }),
      uncontacted: c.uncontacted,
    },
  };
}
