// Helpers for the date picker. Values are wall-clock strings, the same shape the native
// `datetime-local` / `date` inputs produced: `YYYY-MM-DDTHH:mm` or `YYYY-MM-DD`. The server
// reads them in the agency's timezone (`parseAgencyLocal`), so no timezone is met here.

import { addDaysToKey } from './agency-day';

const VALUE = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/;

export type PickerValue = { date: string; time: string | null };

/** Splits a picker value into its date key and `HH:mm` time; anything malformed is null. */
export function parsePickerValue(value: string | null | undefined): PickerValue | null {
  const m = value ? VALUE.exec(value) : null;
  if (!m || addDaysToKey(m[1], 0) !== m[1]) return null;
  const time = m[2] ?? null;
  if (time) {
    const [h, min] = time.split(':').map(Number);
    if (h > 23 || min > 59) return null;
  }
  return { date: m[1], time };
}

/** Joins a date key and an optional time back into a picker value. */
export function toPickerValue(date: string, time: string | null): string {
  return time ? `${date}T${time}` : date;
}

/** The first day (`YYYY-MM-01`) of the month holding `key`, moved by `months`. */
export function monthStart(key: string, months = 0): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
}

/** Day of week of a date key, 0 = Monday … 6 = Sunday. */
export function weekdayIndex(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Six Monday-first weeks (42 date keys) covering the month that holds `key`. */
export function monthGrid(key: string): string[] {
  const first = monthStart(key);
  const start = addDaysToKey(first, -weekdayIndex(first));
  return Array.from({ length: 42 }, (_, i) => addDaysToKey(start, i));
}

/** Whether `key` is inside the optional `[min, max]` date range (inclusive). */
export function inRange(key: string, min?: string | null, max?: string | null): boolean {
  return (!min || key >= min) && (!max || key <= max);
}

/** `HH:mm` slots from `fromHour` up to and including `toHour`:00, every `stepMinutes`. */
export function timeSlots(fromHour = 7, toHour = 21, stepMinutes = 30): string[] {
  const slots: string[] = [];
  for (let minutes = fromHour * 60; minutes <= toHour * 60; minutes += stepMinutes) {
    slots.push(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  }
  return slots;
}

const TYPED_TIME = /^(\d{1,2})(?:[:.\s]?(\d{2}))?$/;

/** A typed time ("9", "930", "9:30", "09.30") as `HH:mm`; null when it is not a real time. */
export function parseTypedTime(input: string): string | null {
  const m = TYPED_TIME.exec(input.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** The next Monday strictly after `key`. */
export function nextMonday(key: string): string {
  return addDaysToKey(key, 7 - weekdayIndex(key));
}

/** A date key for a local `Date` (the browser's wall clock). */
export function localDateKey(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
