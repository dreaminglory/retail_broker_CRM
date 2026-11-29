import { TZDate } from '@date-fns/tz';
import { startOfDay, addDays, subDays, format } from 'date-fns';

export const DEFAULT_AGENCY_TIMEZONE = 'Europe/Sofia';

/**
 * Returns the exact time `days` ago at the start of the day in the given timezone.
 * Used for stale queries.
 */
export function getStaleThreshold(timezone: string, days: number = 7, now: Date = new Date()) {
  const tzDate = new TZDate(now, timezone);
  const targetDay = subDays(tzDate, days);
  return startOfDay(targetDay).toISOString();
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const WITH_OFFSET = /T.*(Z|[+-]\d{2}:\d{2})$/;

/**
 * Parses a wall-clock value from a `datetime-local` input (`YYYY-MM-DDTHH:mm`)
 * as agency time, so the server's own timezone never shifts a due date.
 * A value that already names its offset (an ISO instant) is kept as is.
 * Returns null for anything else.
 */
export function parseAgencyLocal(value: string, timezone: string): Date | null {
  if (WITH_OFFSET.test(value)) {
    const instant = new Date(value);
    return isNaN(instant.getTime()) ? null : instant;
  }
  const m = LOCAL_DATE_TIME.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return new Date(new TZDate(y, mo - 1, d, h, mi, timezone).getTime());
}

export type TodayBucket = 'overdue' | 'dueToday' | 'upcoming' | 'later';

export type TodayWindows = {
  overdueBefore: string;
  dueToday: { from: string; before: string };
  upcoming: { from: string; before: string };
};

/**
 * The Today sections as half-open UTC ranges, so each pending task falls in
 * exactly one: overdue before now, due today from now to agency midnight,
 * upcoming from tomorrow through day +`upcomingDays`.
 */
export function getTodayWindows(timezone: string, now: Date = new Date(), upcomingDays = 3): TodayWindows {
  const today = startOfDay(new TZDate(now, timezone));
  const utc = (d: Date) => new Date(d.getTime()).toISOString();
  const tomorrow = utc(addDays(today, 1));
  return {
    overdueBefore: utc(now),
    dueToday: { from: utc(now), before: tomorrow },
    upcoming: { from: tomorrow, before: utc(addDays(today, upcomingDays + 1)) },
  };
}

/** Which Today section a pending task due at `dueAt` belongs to. */
export function todayBucket(dueAt: string, timezone: string, now: Date = new Date()): TodayBucket {
  const w = getTodayWindows(timezone, now);
  const due = new Date(dueAt).getTime();
  if (due < new Date(w.overdueBefore).getTime()) return 'overdue';
  if (due < new Date(w.dueToday.before).getTime()) return 'dueToday';
  if (due < new Date(w.upcoming.before).getTime()) return 'upcoming';
  return 'later';
}

/** The inverse of `parseAgencyLocal`: an instant as a `datetime-local` value in agency time. */
export function toAgencyLocalInput(iso: string, timezone: string): string {
  return format(new TZDate(new Date(iso), timezone), "yyyy-MM-dd'T'HH:mm");
}

/** The agency-local calendar date as `YYYY-MM-DD`: the idempotency key of a daily send (AD-051). */
export function agencyDateKey(timezone: string, now: Date = new Date()): string {
  return format(new TZDate(now, timezone), 'yyyy-MM-dd');
}

const DIGEST_HOUR = 8;

/** Whether `now` is 08:xx on a Monday to Friday in the agency's timezone: when its digest goes out. */
export function isDigestTime(timezone: string, now: Date = new Date()): boolean {
  const local = new TZDate(now, timezone);
  const weekday = local.getDay();
  return weekday >= 1 && weekday <= 5 && local.getHours() === DIGEST_HOUR;
}

// ── Week strip (spec work-views rule 9, FR-TOD-06) ───────────────────────────
// Days are agency-local calendar dates as `YYYY-MM-DD` keys; only `agencyDayRange` and
// `bucketByAgencyDay` meet the timezone.

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date key `n` calendar days from `key` (UTC arithmetic on a date, so no DST shift). */
export function addDaysToKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** `?day=` as a real date today or later; a missing, malformed or past value is `today`. */
export function parseAgencyDay(value: string | string[] | null | undefined, today: string): string {
  const first = Array.isArray(value) ? value[0] : value;
  const m = first ? DAY_KEY.exec(first) : null;
  if (!m || addDaysToKey(first!, 0) !== first) return today;
  return first! >= today ? first! : today;
}

const WEEK = 7;

/**
 * The strip's seven days holding `selected`: from today, moved in steps of seven. `prev` is
 * the first day of the previous seven (null in the current week), `next` of the following.
 */
export function weekWindow(selected: string, today: string): { days: string[]; prev: string | null; next: string } {
  const offset = Math.round((Date.parse(selected) - Date.parse(today)) / 86_400_000);
  const start = addDaysToKey(today, Math.floor(Math.max(offset, 0) / WEEK) * WEEK);
  return {
    days: Array.from({ length: WEEK }, (_, i) => addDaysToKey(start, i)),
    prev: start === today ? null : addDaysToKey(start, -WEEK),
    next: addDaysToKey(start, WEEK),
  };
}

/** `days` agency days from `key` as a half-open UTC range (23 or 25 hours on a DST day). */
export function agencyDayRange(key: string, timezone: string, days = 1): { from: string; before: string } {
  const at = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(new TZDate(y, m - 1, d, timezone).getTime()).toISOString();
  };
  return { from: at(key), before: at(addDaysToKey(key, days)) };
}

/** Pending tasks per agency-local date for the `length` days from `from`; others are ignored. */
export function bucketByAgencyDay(
  dueAts: readonly string[],
  timezone: string,
  from: string,
  length = WEEK,
): { date: string; count: number }[] {
  const days = Array.from({ length }, (_, i) => ({ date: addDaysToKey(from, i), count: 0 }));
  const index = new Map(days.map((day, i) => [day.date, i]));
  for (const dueAt of dueAts) {
    const i = index.get(agencyDateKey(timezone, new Date(dueAt)));
    if (i !== undefined) days[i].count += 1;
  }
  return days;
}
