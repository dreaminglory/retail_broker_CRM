import { describe, expect, it } from 'vitest';
import { isFilteredContactList, parseContactListFilters } from './list-filters';

const ID = '11111111-1111-4111-8111-111111111111';

describe('parseContactListFilters', () => {
  it('shows every active contact by default', () => {
    expect(parseContactListFilters({})).toEqual({ status: 'active' });
  });

  it('reads the tab, the broker and the temperature from the URL', () => {
    expect(
      parseContactListFilters({ role: 'buyer', broker: ID, temperature: 'hot', status: 'archived', search: 'Иван' }),
    ).toEqual({ status: 'archived', role: 'buyer', responsible: ID, temperature: 'hot', search: 'Иван' });
  });

  it('reads "no responsible broker" as its own value', () => {
    expect(parseContactListFilters({ broker: 'none' })).toEqual({ status: 'active', responsible: 'none' });
  });

  it('ignores values that are not valid instead of failing the page', () => {
    expect(
      parseContactListFilters({ role: 'partner', broker: 'x', temperature: 'boiling', status: 'deleted', search: '  ' }),
    ).toEqual({ status: 'active' });
  });

  it('takes the first value of a repeated parameter', () => {
    expect(parseContactListFilters({ role: ['tenant', 'buyer'] })).toEqual({ status: 'active', role: 'tenant' });
  });
});

describe('isFilteredContactList', () => {
  it('is false only for active contacts with no tab or filter', () => {
    expect(isFilteredContactList({ status: 'active' })).toBe(false);
  });

  it('is true for a tab, a filter, a search or another status', () => {
    expect(isFilteredContactList({ status: 'active', role: 'tenant' })).toBe(true);
    expect(isFilteredContactList({ status: 'active', temperature: 'hot' })).toBe(true);
    expect(isFilteredContactList({ status: 'active', responsible: 'none' })).toBe(true);
    expect(isFilteredContactList({ status: 'active', search: 'ivan' })).toBe(true);
    expect(isFilteredContactList({ status: 'archived' })).toBe(true);
  });
});
