import type { Viewing } from './types';

/** What "На оглед" needs from a viewing (property-deals Task 15). */
export type CurrentViewingRow = Pick<Viewing, 'scheduled_at' | 'duration_minutes' | 'status'>;

/** The longest a viewing runs (the table's `duration_minutes` CHECK): how far back a query looks. */
export const MAX_VIEWING_MINUTES = 240;

/**
 * How far ahead the layout loads a member's viewings. The layout does not re-render on navigation,
 * so a viewing that starts later than this after the last full load shows only after the next one.
 */
export const VIEWING_LOOKAHEAD_HOURS = 24;

const MINUTE_MS = 60_000;

/**
 * The end of the viewing the member is at now, as an ISO instant, or null (AC-11): a `scheduled`
 * viewing with `scheduled_at <= now < scheduled_at + duration`. Overlapping ones run to the later
 * end. There is no manual status: the Свободен / На оглед / Зает switch waits for `lead-flow`.
 */
export function onViewingUntil(viewings: readonly CurrentViewingRow[], now: Date): string | null {
  let until: number | null = null;
  for (const viewing of viewings) {
    if (viewing.status !== 'scheduled') continue;
    const start = new Date(viewing.scheduled_at).getTime();
    const end = start + viewing.duration_minutes * MINUTE_MS;
    if (start <= now.getTime() && now.getTime() < end && (until === null || end > until)) until = end;
  }
  return until === null ? null : new Date(until).toISOString();
}

/**
 * The next instant after `now` at which `onViewingUntil` can change (a scheduled viewing's start or
 * end), in epoch ms, or null when none is ahead. The layout loads the viewings once, so the chip
 * re-checks itself at this instant: on at a later viewing's start, off at its end.
 */
export function nextChangeAt(viewings: readonly CurrentViewingRow[], now: Date): number | null {
  let next: number | null = null;
  for (const viewing of viewings) {
    if (viewing.status !== 'scheduled') continue;
    const start = new Date(viewing.scheduled_at).getTime();
    const end = start + viewing.duration_minutes * MINUTE_MS;
    const edge = start > now.getTime() ? start : end > now.getTime() ? end : null;
    if (edge !== null && (next === null || edge < next)) next = edge;
  }
  return next;
}
