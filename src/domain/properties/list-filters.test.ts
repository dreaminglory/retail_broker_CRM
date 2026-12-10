import { describe, expect, it } from 'vitest';
import { hasListingFilter, isFilteredList, parsePropertyListFilters, widensActiveTab } from './list-filters';

const ID = '11111111-1111-4111-8111-111111111111';

describe('parsePropertyListFilters', () => {
  it('shows active properties with no other filter by default', () => {
    expect(parsePropertyListFilters({})).toEqual({ status: 'active' });
  });

  it('reads every filter from the URL', () => {
    expect(
      parsePropertyListFilters({
        type: 'apartment',
        settlement: ID,
        area: ID,
        offer: 'sale',
        listing: 'reserved',
        min: '150000',
        max: '200 000',
        rooms: '2',
        broker: ID,
        status: 'reserved',
        view: 'grid',
      }),
    ).toEqual({
      type: 'apartment',
      settlementId: ID,
      areaId: ID,
      offerType: 'sale',
      listingStatus: 'reserved',
      priceMin: 150000,
      priceMax: 200000,
      rooms: 2,
      assignedTo: ID,
      status: 'reserved',
      view: 'grid',
    });
  });

  it('ignores values that are not valid instead of failing the page', () => {
    expect(
      parsePropertyListFilters({ type: 'castle', settlement: 'x', min: '-5', max: 'abc', rooms: '12', status: 'gone', offer: 'lease', view: 'map' }),
    ).toEqual({ status: 'active' });
  });

  it('reads every tab, and lands on Активни for the old status=all (AC-4)', () => {
    for (const status of ['active', 'reserved', 'closed', 'archived'] as const) {
      expect(parsePropertyListFilters({ status })).toEqual({ status });
    }
    expect(parsePropertyListFilters({ status: 'all' })).toEqual({ status: 'active' });
  });

  it('reads the list or grid view and ignores any other', () => {
    expect(parsePropertyListFilters({ view: 'list' })).toEqual({ status: 'active', view: 'list' });
    expect(parsePropertyListFilters({ view: 'map' })).toEqual({ status: 'active' });
  });

  it('takes the first value of a repeated parameter', () => {
    expect(parsePropertyListFilters({ type: ['plot', 'garage'] })).toMatchObject({ type: 'plot' });
  });
});

describe('the Табло health filters', () => {
  it('reads ?market=60 and ?broker=none, and nothing else for them', () => {
    expect(parsePropertyListFilters({ market: '60' })).toEqual({ status: 'active', marketDays: 60 });
    expect(parsePropertyListFilters({ broker: 'none' })).toEqual({ status: 'active', unowned: true });
    expect(parsePropertyListFilters({ market: '30' })).toEqual({ status: 'active' });
    expect(parsePropertyListFilters({ market: '60', broker: ID })).toEqual({ status: 'active', marketDays: 60, assignedTo: ID });
  });

  it('?market=60 filters on listings and counts as a narrowed list', () => {
    expect(hasListingFilter({ status: 'active', marketDays: 60 })).toBe(true);
    expect(isFilteredList({ status: 'active', unowned: true })).toBe(true);
  });

  it('widens Активни to every active property, and only there', () => {
    expect(widensActiveTab({ status: 'active', marketDays: 60 })).toBe(true);
    expect(widensActiveTab({ status: 'active', unowned: true })).toBe(true);
    expect(widensActiveTab({ status: 'active' })).toBe(false);
    expect(widensActiveTab({ status: 'reserved', unowned: true })).toBe(false);
  });
});

describe('hasListingFilter', () => {
  it('is true only for offer type, listing status or price', () => {
    expect(hasListingFilter({ status: 'active', type: 'apartment', rooms: 2 })).toBe(false);
    expect(hasListingFilter({ status: 'active', offerType: 'rent' })).toBe(true);
    expect(hasListingFilter({ status: 'active', listingStatus: 'closed' })).toBe(true);
    expect(hasListingFilter({ status: 'active', priceMax: 200000 })).toBe(true);
  });
});

describe('isFilteredList', () => {
  it('is false only for Активни with no filter, whatever the view', () => {
    expect(isFilteredList({ status: 'active' })).toBe(false);
    expect(isFilteredList({ status: 'active', view: 'grid' })).toBe(false);
  });

  it('is true in another tab, so an empty tab never says there are no properties yet', () => {
    expect(isFilteredList({ status: 'archived' })).toBe(true);
    expect(isFilteredList({ status: 'reserved' })).toBe(true);
    expect(isFilteredList({ status: 'active', type: 'plot' })).toBe(true);
  });
});
