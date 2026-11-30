import { describe, expect, it } from 'vitest';

import type { OpportunityPropertyWithProperty, PropertyLinkStatus } from './types';
import { viewedPropertyLinks } from './viewed';

const link = (
  id: string,
  relation: 'subject' | 'candidate',
  status: PropertyLinkStatus | null,
): OpportunityPropertyWithProperty =>
  ({ id, relation, status }) as OpportunityPropertyWithProperty;

describe('viewedPropertyLinks', () => {
  it('lists the candidates that are not rejected, in order', () => {
    const links = [
      link('a', 'candidate', 'candidate'),
      link('b', 'candidate', 'rejected'),
      link('c', 'candidate', 'viewed'),
      link('d', 'candidate', 'offered'),
      link('e', 'candidate', 'selected'),
    ];
    expect(viewedPropertyLinks(links).map((l) => l.id)).toEqual(['a', 'c', 'd', 'e']);
  });

  it("leaves out a seller or landlord deal's subject link, whose status is NULL", () => {
    expect(viewedPropertyLinks([link('s', 'subject', null)])).toEqual([]);
  });
});
