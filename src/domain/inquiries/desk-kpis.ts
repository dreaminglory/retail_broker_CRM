import { TZDate } from '@date-fns/tz';
import { startOfDay, subDays } from 'date-fns';
import type { InquiryStatus } from './types';

/**
 * The inquiry desk's four figures (FR-INQ-18, FR-INQ-19, AD-069), computed on read. Imports are
 * left out before the rows get here (their `received_at` is historical); a NULL `contacted_at`
 * is unmeasured and never counts as an instant reply.
 */

/** Days the reply median and the conversion look back over, today included. */
export const DESK_WINDOW_DAYS = 30;
/** A `new` inquiry older than this is "waiting". */
export const WAITING_AFTER_MS = 60 * 60 * 1000;

export type DeskKpiRow = {
  id: string;
  status: InquiryStatus;
  received_at: string;
  contacted_at: string | null;
  caller_name: string | null;
  caller_phone: string | null;
  source_id: string | null;
};

export type DeskKpis = {
  newToday: number;
  /** Of today's, how many are still `new`. */
  newTodayOpen: number;
  /** Median minutes from received to first contact over the window; null with no replies. */
  medianReplyMinutes: number | null;
  replies: number;
  waiting: number;
  /** The caller who has waited longest. */
  longestWaiter: { caller: string | null; sourceId: string | null; receivedAt: string } | null;
  /** converted ÷ all over the window, 0–100; null with no inquiries. */
  conversionPercent: number | null;
  windowTotal: number;
};

/** Start of the window: agency midnight `DESK_WINDOW_DAYS - 1` days before today. */
export function deskWindowStart(now: Date, timezone: string): Date {
  return new Date(startOfDay(subDays(new TZDate(now, timezone), DESK_WINDOW_DAYS - 1)).getTime());
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The four figures from the agency's non-imported inquiries: every one received in the window,
 * plus any older one still `new` (it may be waiting).
 */
export function deskKpis(rows: readonly DeskKpiRow[], now: Date, timezone: string): DeskKpis {
  const todayStart = new Date(startOfDay(new TZDate(now, timezone)).getTime()).getTime();
  const windowStart = deskWindowStart(now, timezone).getTime();
  const nowMs = now.getTime();

  const received = (row: DeskKpiRow) => new Date(row.received_at).getTime();
  const inWindow = rows.filter((row) => received(row) >= windowStart && received(row) <= nowMs);
  const today = inWindow.filter((row) => received(row) >= todayStart);

  const replyMinutes = inWindow.flatMap((row) =>
    row.contacted_at ? [Math.max(0, new Date(row.contacted_at).getTime() - received(row)) / 60_000] : [],
  );

  const waiting = rows
    .filter((row) => row.status === 'new' && received(row) < nowMs - WAITING_AFTER_MS)
    .sort((a, b) => received(a) - received(b) || a.id.localeCompare(b.id));
  const longest = waiting[0];

  const converted = inWindow.filter((row) => row.status === 'converted').length;

  return {
    newToday: today.length,
    newTodayOpen: today.filter((row) => row.status === 'new').length,
    medianReplyMinutes: median(replyMinutes),
    replies: replyMinutes.length,
    waiting: waiting.length,
    longestWaiter: longest
      ? { caller: longest.caller_name || longest.caller_phone, sourceId: longest.source_id, receivedAt: longest.received_at }
      : null,
    conversionPercent: inWindow.length ? Math.round((converted / inWindow.length) * 100) : null,
    windowTotal: inWindow.length,
  };
}

/** How a duration reads (spec rule 6): minutes under an hour, hours and minutes under a day, else days. */
export type DurationParts = { minutes: number } | { hours: number; minutes: number } | { days: number };

export function durationParts(totalMinutes: number): DurationParts {
  const minutes = Math.max(0, Math.round(totalMinutes));
  if (minutes < 60) return { minutes };
  if (minutes < 24 * 60) return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
  return { days: Math.round(minutes / (24 * 60)) };
}
