import type { RecentEntityType, RecentItem, RecentView } from './types';

/** `"contact:<id>"`: one key per record across the four types. */
export function recentKey(type: RecentEntityType, id: string): string {
  return `${type}:${id}`;
}

/**
 * The sidebar's rows from the user's views (newest first) and the records that still resolve under
 * RLS. A view whose record is gone (merged, deleted, another agency) is skipped and an older one
 * fills its place (AD-077).
 */
export function assembleRecent(
  views: readonly RecentView[],
  resolved: ReadonlyMap<string, Omit<RecentItem, 'viewedAt'>>,
  limit: number,
): RecentItem[] {
  const items: RecentItem[] = [];
  for (const view of views) {
    const found = resolved.get(recentKey(view.entity_type, view.entity_id));
    if (!found) continue;
    items.push({ ...found, viewedAt: view.viewed_at });
    if (items.length === limit) break;
  }
  return items;
}

export function recentHref(type: RecentEntityType, id: string): string {
  switch (type) {
    case 'contact':
      return `/contacts/${id}`;
    case 'opportunity':
      return `/opportunities/${id}`;
    case 'property':
      return `/properties/${id}`;
    case 'inquiry':
      // Inquiries open in the list's side panel, not a page of their own.
      return `/inquiries?id=${id}`;
  }
}
