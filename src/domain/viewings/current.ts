import type { Viewing } from './types';

/** What "На оглед" needs from a viewing (property-deals Task 15). */
export type CurrentViewingRow = Pick<Viewing, 'scheduled_at' | 'duration_minutes' | 'status'>;

/** The longest a viewing runs (the table's `duration_minutes` CHECK): how far back a query looks. */
export const MAX_VIEWING_MINUTES = 240;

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
