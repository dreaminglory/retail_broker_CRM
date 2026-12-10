import { z } from 'zod';
import { LISTING_STATUSES, OFFER_TYPES } from '@/domain/listings/validation';
import type { ListingStatus, OfferType } from '@/domain/listings/types';
import type { PropertyType } from './types';
import { PROPERTY_TYPES } from './validation';
import { pickParam as pick, type SearchParamValue as Param } from '@/lib/url-state';

/** The `/properties` tabs, in `property_list_v.tab` (spec: app-polish, Properties). */
export const PROPERTY_TABS = ['active', 'reserved', 'closed', 'archived'] as const;
export type PropertyTab = (typeof PROPERTY_TABS)[number];

export const PROPERTY_VIEWS = ['list', 'grid'] as const;
export type PropertyView = (typeof PROPERTY_VIEWS)[number];

/** The `/properties` filters, kept in the URL (spec: properties, Screens; app-polish). */
export type PropertyListFilters = {
  status: PropertyTab;
  view?: PropertyView;
  type?: PropertyType;
  settlementId?: string;
  areaId?: string;
  offerType?: OfferType;
  listingStatus?: ListingStatus;
  priceMin?: number;
  priceMax?: number;
  rooms?: number;
  assignedTo?: string;
  /** `?broker=none`: no responsible broker, or one who is no longer an active member (Табло health). */
  unowned?: true;
  /** `?market=60`: on the market 60 days or more, as Табло's health row counts it. */
  marketDays?: typeof ON_MARKET_DAYS;
};

/** The health row's age limit: an active listing listed on or before agency today minus these days. */
export const ON_MARKET_DAYS = 60;


const uuid = z.string().uuid();
const price = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() ? Number(value.replace(/[\s ]/g, '')) : undefined),
  z.number().nonnegative(),
);


/**
 * A filter that isn't valid is ignored, so a stale or edited link still shows a list. The old
 * `?status=all` is one of those: it lands on Активни (app-polish AC-4).
 */
export function parsePropertyListFilters(params: Record<string, Param>): PropertyListFilters {
  const filters: PropertyListFilters = {
    status: pick(z.enum(PROPERTY_TABS), params.status) ?? 'active',
    view: pick(z.enum(PROPERTY_VIEWS), params.view),
    type: pick(z.enum(PROPERTY_TYPES), params.type),
    settlementId: pick(uuid, params.settlement),
    areaId: pick(uuid, params.area),
    offerType: pick(z.enum(OFFER_TYPES), params.offer),
    listingStatus: pick(z.enum(LISTING_STATUSES), params.listing),
    priceMin: pick(price, params.min),
    priceMax: pick(price, params.max),
    rooms: pick(z.coerce.number().int().min(1).max(9), params.rooms),
    assignedTo: pick(uuid, params.broker),
    unowned: pick(z.literal('none').transform(() => true as const), params.broker),
    marketDays: pick(z.literal(String(ON_MARKET_DAYS)).transform((): typeof ON_MARKET_DAYS => ON_MARKET_DAYS), params.market),
  };
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)) as PropertyListFilters;
}

/**
 * Offer type, listing status and price filter on listings: only properties with a matching
 * listing show. Without them, properties without listings show too.
 */
export function hasListingFilter(filters: PropertyListFilters): boolean {
  return (
    filters.offerType !== undefined ||
    filters.listingStatus !== undefined ||
    filters.priceMin !== undefined ||
    filters.priceMax !== undefined ||
    filters.marketDays !== undefined
  );
}

/**
 * Табло's health rows count every `properties.status = 'active'` property, so a link from them
 * lists those, whichever tab the property sits in (a reserved one counts as on the market).
 */
export function widensActiveTab(filters: PropertyListFilters): boolean {
  return filters.status === 'active' && (filters.unowned === true || filters.marketDays !== undefined);
}

/**
 * Whether the list is narrowed: a tab other than Активни or any filter (the view isn't one). An
 * empty list then says nothing matches, not that the agency has no properties yet.
 */
export function isFilteredList(filters: PropertyListFilters): boolean {
  return filters.status !== 'active' || Object.keys(filters).some((key) => key !== 'status' && key !== 'view');
}
