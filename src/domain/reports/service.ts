import type { SupabaseClient } from '@supabase/supabase-js';
import { buildFunnel, buildSources } from './funnel';
import { comparisonSpan, delta, periodSpan } from './periods';
import { ReportRepository } from './repository';
import type { ReportParams } from './validation';
import type { DashboardData, KpiRow } from './types';

const MONTHS = 12;

export class ReportService {
  private readonly repo: ReportRepository;

  constructor(db: SupabaseClient) {
    this.repo = new ReportRepository(db);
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
