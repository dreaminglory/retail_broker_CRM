import type { ContactRole } from '@/domain/contacts/types';

export const RECENT_ENTITY_TYPES = ['contact', 'opportunity', 'property', 'inquiry'] as const;
export type RecentEntityType = (typeof RECENT_ENTITY_TYPES)[number];

/** How many rows the sidebar shows (spec rule 11); the table keeps 20. */
export const RECENT_ITEMS_SHOWN = 5;

/** A `recent_views` row: one record a user opened. */
export type RecentView = { entity_type: RecentEntityType; entity_id: string; viewed_at: string };

/** What the subline needs, untranslated: the UI turns it into "Купувач", "Двустаен · 65 м²". */
export type RecentDetail =
  | { type: 'contact'; role: ContactRole | null }
  | { type: 'opportunity'; dealType: string }
  | { type: 'property'; code: number; propertyType: string; rooms: number | null; areaM2: number | null }
  | { type: 'inquiry'; sourceName: string | null };

export type RecentItem = {
  type: RecentEntityType;
  id: string;
  title: string;
  viewedAt: string;
  detail: RecentDetail;
};
