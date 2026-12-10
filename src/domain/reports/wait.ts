export type WaitParts =
  | { key: 'seconds'; values: { count: number } }
  | { key: 'minutes'; values: { count: number } }
  | { key: 'hours'; values: { hours: number } }
  | { key: 'hoursMinutes'; values: { hours: number; minutes: number } }
  | { key: 'days'; values: { days: number } }
  | { key: 'daysHours'; values: { days: number; hours: number } };

/**
 * A wait (speed to first contact) as the two largest units that matter ("12 мин", "2 ч 5 мин", "1 д 3 ч"), rounded to the
 * nearest minute above a minute. Returns the message key under `Dashboard.report.duration`.
 * Not `durationParts` in `inquiries/desk-kpis`, which takes minutes and has other units.
 */
export function waitParts(seconds: number): WaitParts {
  if (seconds < 60) return { key: 'seconds', values: { count: Math.round(seconds) } };
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return { key: 'minutes', values: { count: totalMinutes } };
  const totalHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (totalHours < 24) {
    return minutes === 0
      ? { key: 'hours', values: { hours: totalHours } }
      : { key: 'hoursMinutes', values: { hours: totalHours, minutes } };
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours === 0 ? { key: 'days', values: { days } } : { key: 'daysHours', values: { days, hours } };
}
