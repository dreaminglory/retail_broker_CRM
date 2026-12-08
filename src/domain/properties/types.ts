/**
 * Property domain types (spec: properties; AD-056, AD-057).
 * A property is the physical asset; price and offer live on listings, owners on parties.
 */
import type { Area } from '@/domain/areas/types';
import type { Listing } from '@/domain/listings/types';
import type { Settlement } from '@/domain/settlements/types';
import type { PropertyTab } from './list-filters';

export type PropertyType = 'apartment' | 'studio' | 'maisonette' | 'house' | 'house_floor' | 'plot' | 'garage';

export type Construction = 'brick' | 'panel' | 'epk' | 'timber' | 'other';

export type PropertyStatus = 'active' | 'archived';

export type Property = {
  id: string;
  agency_id: string;
  /** Per-agency number shown as #1042, set by the database (L9). */
  code: number;
  type: PropertyType;
  rooms: number | null;
  area_m2: number | null;
  plot_m2: number | null;
  floor: number | null;
  floors_total: number | null;
  construction: Construction | null;
  year_built: number | null;
  settlement_id: string;
  area_id: string | null;
  address: string | null;
  location_note: string | null;
  assigned_to: string | null;
  description: string | null;
  status: PropertyStatus;
  external_ref: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * What `property_list_v` adds to a property: its tab, and the latest price change in the last
 * 30 days of the listing its row shows (open first, sale first; null when none).
 */
export type PropertyListFields = {
  tab: PropertyTab;
  price_listing_id: string | null;
  price_delta: number | null;
  price_changed_at: string | null;
};

/** A row of `property_list_v` with its open (`active` or `reserved`) listings. */
export type PropertyWithOpenListings = Property &
  PropertyListFields & {
    open_listings: Pick<Listing, 'id' | 'offer_type' | 'price' | 'status'>[];
  };

/** The tab counts of `/properties` and the drops since the agency-local day 6 days ago. */
export type PropertyListCounts = Record<PropertyTab, number> & { droppedThisWeek: number };

/** A property with its location names in the user's locale. */
export type PropertyListItem = Property & {
  settlement_name: string;
  area_name: string | null;
};

/** A row of `/properties`. */
export type PropertyListRow = PropertyWithOpenListings & PropertyListItem;

/** A property with its location names and responsible broker, for its page. */
export type PropertyDetail = Property & {
  settlement: Settlement;
  area: Pick<Area, 'id' | 'name'> | null;
  assignee: { id: string; display_name: string } | null;
};

/** A property in a picker: active only, with its location names. */
export type PropertyOption = Pick<
  PropertyListItem,
  'id' | 'code' | 'type' | 'rooms' | 'area_m2' | 'address' | 'status' | 'settlement_name' | 'area_name'
>;
