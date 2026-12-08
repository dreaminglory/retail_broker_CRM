import type { BellGroupSpan, NotificationRow } from './types';

export const GROUP_WINDOW_MS = 60_000;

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

/**
 * The span a grouped line stands for (null for a single row or a row with no actor). A group cut
 * off by the read limit (`truncated`) may have more rows in the database, so its span reaches
 * back the whole grouping minute from its newest row; otherwise it ends at its oldest row read.
 */
export function groupSpan(group: readonly NotificationRow[], truncated: boolean): BellGroupSpan | null {
  const head = group[0];
  const tail = group.at(-1);
  if (group.length < 2 || !head || !tail || head.actor_id === null) return null;
  return {
    kind: head.kind,
    actorId: head.actor_id,
    from: truncated ? new Date(Date.parse(head.created_at) - GROUP_WINDOW_MS).toISOString() : tail.created_at,
    to: head.created_at,
  };
}
