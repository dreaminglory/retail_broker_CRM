import { addDaysToKey } from '@/lib/time/agency-day';

export const REPORT_PERIODS = ['week', 'month', 'quarter', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** Agency-local calendar dates as `YYYY-MM-DD`, both ends inclusive. */
export type DateSpan = { from: string; to: string };

const DAY_MS = 86_400_000;

function parts(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number);
  return [y, m, d];
}

function key(y: number, m: number, d: number): string {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

/** First day of the period holding `day`. Weeks start on Monday. */
function periodStart(period: ReportPeriod, day: string): string {
  const [y, m, d] = parts(day);
  switch (period) {
    case 'week': {
      const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
      return addDaysToKey(day, -((weekday + 6) % 7));
    }
    case 'month':
      return key(y, m, 1);
    case 'quarter':
      return key(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
    case 'year':
      return key(y, 1, 1);
  }
}

/** The current calendar week (Mon-Sun), month, quarter or year, from its first day to `today`. */
export function periodSpan(period: ReportPeriod, today: string): DateSpan {
  return { from: periodStart(period, today), to: today };
}

/** Days in the span, both ends counted. */
function spanDays(span: DateSpan): number {
  return Math.round((Date.parse(span.to) - Date.parse(span.from)) / DAY_MS) + 1;
}

/**
 * The same number of days from the start of the previous period, clamped to that period's
 * last day (31 Dec compares with 1-30 Nov). `span` is a `periodSpan` of `period`.
 */
export function comparisonSpan(period: ReportPeriod, span: DateSpan): DateSpan {
  const previousEnd = addDaysToKey(span.from, -1);
  const from = periodStart(period, previousEnd);
  const to = addDaysToKey(from, spanDays(span) - 1);
  return { from, to: to < previousEnd ? to : previousEnd };
}

export type DeltaTone = 'good' | 'bad' | 'neutral';

export type Delta =
  | { kind: 'none' }
  | {
      kind: 'percent' | 'difference';
      direction: 'up' | 'down' | 'flat';
      /** Whole percent, or the plain difference; negative when it fell. */
      value: number;
      tone: DeltaTone;
    };

/** Counts with a previous value under this show the difference: a % of a small base misleads. */
const SMALL_COUNT = 10;

/**
 * The change of `current` against `previous` for a KPI tile. "—" (`none`) when either side has
 * no data or the previous is 0. `count` marks whole-number counts (difference under 10);
 * `lowerIsBetter` inverts the tone (speed to first contact).
 */
export function delta(
  current: number | null,
  previous: number | null,
  options: { lowerIsBetter?: boolean; count?: boolean } = {},
): Delta {
  if (current === null || previous === null || previous === 0) return { kind: 'none' };
  const diff = current - previous;
  const direction = diff === 0 ? 'flat' : diff > 0 ? 'up' : 'down';
  const tone: DeltaTone =
    direction === 'flat' ? 'neutral' : (direction === 'up') !== !!options.lowerIsBetter ? 'good' : 'bad';
  if (options.count && previous < SMALL_COUNT) {
    return { kind: 'difference', direction, value: diff, tone };
  }
  return { kind: 'percent', direction, value: Math.round((diff / previous) * 100), tone };
}
