import { TZDate } from '@date-fns/tz';
import { addDaysToKey, isDigestTime } from '@/lib/time/agency-day';
import { delta, periodSpan, type Delta } from '@/domain/reports/periods';
import type { RuleKey } from '@/domain/exceptions/rules';

/**
 * The weekly owner report (spec manager-insight item 20, AD-087): last week (Mon–Sun) against the
 * week before, the open exceptions now with the three rules holding most items, and one row per
 * active member. Pure; the figures come from `weekly_report_data` and the Exceptions view.
 */

/** One week's figures, as `private.report_kpis_for` returns them. */
export type WeeklyKpis = {
  won_count: number;
  won_value: number;
  won_without_value: number;
  new_inquiries: number;
  viewings_done: number;
  median_speed_seconds: number | null;
  uncontacted: number;
};

export type WeeklyMemberRow = {
  member_id: string;
  display_name: string | null;
  won_count: number;
  won_value: number;
  viewings_done: number;
  /** Pending tasks overdue now, as Today counts them. */
  overdue: number;
};

/** `weekly_report_data` as the RPC returns it. */
export type WeeklyReportData = { current: WeeklyKpis; previous: WeeklyKpis; members: WeeklyMemberRow[] };

export type ExceptionRuleCount = { rule: RuleKey; count: number };

/** The Exceptions page's open count and its fullest rules now (snoozed rows left out). */
export type ExceptionSummary = { open: number; topRules: ExceptionRuleCount[] };

export type WeeklyFigure = { value: number | null; delta: Delta };

export type WeeklyReport = {
  figures: {
    won: WeeklyFigure;
    wonValue: WeeklyFigure;
    newInquiries: WeeklyFigure;
    viewings: WeeklyFigure;
    speed: WeeklyFigure;
  };
  wonWithoutValue: number;
  exceptions: ExceptionSummary;
  members: WeeklyMemberRow[];
};

export type ReportedWeek = { from: string; to: string; prevFrom: string; prevTo: string; periodKey: string };

/** The digest's hour (08:xx agency time), on a Monday. */
export function isWeeklyReportTime(timezone: string, now: Date): boolean {
  return isDigestTime(timezone, now) && new TZDate(now, timezone).getDay() === 1;
}

/**
 * The full week before the one holding `today`, and the week before that. Its Monday is the
 * delivery's `period_key`, so a rerun on the same Monday sends nothing (AD-051).
 */
export function reportedWeek(today: string): ReportedWeek {
  const thisMonday = periodSpan('week', today).from;
  const from = addDaysToKey(thisMonday, -7);
  return {
    from,
    to: addDaysToKey(from, 6),
    prevFrom: addDaysToKey(from, -7),
    prevTo: addDaysToKey(from, -1),
    periodKey: from,
  };
}

/** The three rules with most open items, most first; a rule with none is left out. */
export function topExceptionRules(sections: readonly { rule: RuleKey; count: number }[], limit = 3): ExceptionRuleCount[] {
  return sections
    .filter((section) => section.count > 0)
    .map(({ rule, count }) => ({ rule, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/** An empty week is still a report, with zeros (spec A5). */
export function buildWeeklyReport(data: WeeklyReportData, exceptions: ExceptionSummary): WeeklyReport {
  const { current, previous } = data;
  const figure = (now: number | null, before: number | null, options: Parameters<typeof delta>[2] = {}): WeeklyFigure => ({
    value: now,
    delta: delta(now, before, options),
  });
  return {
    figures: {
      won: figure(current.won_count, previous.won_count, { count: true }),
      wonValue: figure(Number(current.won_value), Number(previous.won_value)),
      newInquiries: figure(current.new_inquiries, previous.new_inquiries, { count: true }),
      viewings: figure(current.viewings_done, previous.viewings_done, { count: true }),
      speed: figure(
        current.median_speed_seconds === null ? null : Number(current.median_speed_seconds),
        previous.median_speed_seconds === null ? null : Number(previous.median_speed_seconds),
        { lowerIsBetter: true },
      ),
    },
    wonWithoutValue: current.won_without_value,
    exceptions,
    members: data.members,
  };
}
