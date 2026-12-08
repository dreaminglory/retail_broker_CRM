import type { NotificationRow } from './types';

const GROUP_WINDOW_MS = 60_000;

/**
 * Spec rule 14: consecutive rows (newest first) of the same kind from the same actor within one
 * minute of the line's newest row are one line ("Мария К. ти прехвърли 12 сделки"). A row with
 * no actor stands alone.
 */
export function groupNotifications(rows: readonly NotificationRow[]): NotificationRow[][] {
  const groups: NotificationRow[][] = [];
  for (const row of rows) {
    const current = groups.at(-1);
    const head = current?.[0];
    const joins =
      head !== undefined &&
      head.actor_id !== null &&
      head.actor_id === row.actor_id &&
      head.kind === row.kind &&
      Date.parse(head.created_at) - Date.parse(row.created_at) <= GROUP_WINDOW_MS;
    if (joins) current!.push(row);
    else groups.push([row]);
  }
  return groups;
}
