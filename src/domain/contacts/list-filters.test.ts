import { describe, expect, it } from 'vitest';
import { parseContactListFilters } from './list-filters';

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
