import type { SupabaseClient } from '@supabase/supabase-js';
import { periodSpan } from '@/domain/reports/periods';
import { DomainError } from '@/lib/errors';
import { addDaysToKey } from '@/lib/time/agency-day';
import { NO_OWNER } from './view';

/**
 * The Exceptions trend (spec item 19, AD-086): twelve agency weeks (Mon-Sun, ending with the
 * current one) of the average open items per snapshot day, the critical part apart. Pure.
 */
export type SnapshotDayRow = { day: string; broker_id: string | null; open_count: number; critical_count: number };

/** `broker`: a member id, `none` for the no-owner rows, absent for every row. */
export type TrendFilter = { broker?: string | null };

export type TrendWeek = {
  /** The week's Monday, `YYYY-MM-DD`. */
  start: string;
  /** Snapshot days in the week (of every row, whatever the filter). */
  days: number;
  /** Null when the week has no snapshot day: no bar. */
  average: number | null;
  critical: number | null;
};

export type Trend = {
  weeks: TrendWeek[];
  /** Distinct snapshot days within the twelve weeks. */
  dayCount: number;
  /** Seven snapshot days or more: the chart is worth showing. */
  filled: boolean;
  /** First snapshot day + 7 days (today + 7 with none): when the chart fills in. */
  fillsFrom: string;
};

export const TREND_WEEKS = 12;
export const MIN_TREND_DAYS = 7;

export function buildTrend(rows: readonly SnapshotDayRow[], today: string, filter: TrendFilter): Trend {
  const firstStart = trendStart(today);
  const inRange = rows.filter((r) => r.day >= firstStart && r.day <= today);
  const keep = (r: SnapshotDayRow) =>
    !filter.broker ? true : filter.broker === NO_OWNER ? r.broker_id === null : r.broker_id === filter.broker;

  // Every snapshot day counts, with the filter or not: a member with nothing open that day has no row.
  const perDay = new Map<string, { open: number; critical: number }>();
  for (const r of inRange) {
    const entry = perDay.get(r.day) ?? { open: 0, critical: 0 };
    if (keep(r)) {
      entry.open += r.open_count;
      entry.critical += r.critical_count;
    }
    perDay.set(r.day, entry);
  }

  const weeks: TrendWeek[] = Array.from({ length: TREND_WEEKS }, (_, i) => {
    const start = addDaysToKey(firstStart, i * 7);
    const end = addDaysToKey(start, 6);
    let days = 0, open = 0, critical = 0;
    for (const [day, entry] of perDay) {
      if (day < start || day > end) continue;
      days += 1;
      open += entry.open;
      critical += entry.critical;
    }
    return { start, days, average: days ? open / days : null, critical: days ? critical / days : null };
  });

  const first = [...perDay.keys()].sort()[0];
  return {
    weeks,
    dayCount: perDay.size,
    filled: perDay.size >= MIN_TREND_DAYS,
    fillsFrom: addDaysToKey(first ?? today, 7),
  };
}

const PAGE = 1000;

/** Reads `exception_snapshots` with the caller's own client (owner/manager only through RLS). */
export class ExceptionTrendRepository {
  constructor(private readonly db: SupabaseClient) {}

  /** The agency's rows from `fromDay` on, paged past the API's row cap. */
  async rowsSince(agencyId: string, fromDay: string): Promise<SnapshotDayRow[]> {
    const rows: SnapshotDayRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.db
        .from('exception_snapshots')
        .select('day, broker_id, open_count, critical_count')
        .eq('agency_id', agencyId)
        .gte('day', fromDay)
        .order('day')
        .order('rule')
        .order('broker_id', { nullsFirst: true })
        .range(from, from + PAGE - 1);
      if (error) throw new DomainError('errors.loadFailed', `Failed to load exception snapshots: ${error.message}`);
      rows.push(...(data as SnapshotDayRow[]));
      if (!data || data.length < PAGE) return rows;
    }
  }
}

/** The Monday of the first of the twelve weeks. */
export function trendStart(today: string): string {
  return addDaysToKey(periodSpan('week', today).from, -7 * (TREND_WEEKS - 1));
}
