import { describe, expect, it } from 'vitest';
import { mandatesByListing, openMandates } from './summary';
import type { MandateWithListing } from './types';

function mandate(id: string, listingId: string, values: Partial<MandateWithListing> = {}): MandateWithListing {
  return {
    id,
    agency_id: 'a',
    listing_id: listingId,
    property_id: 'p',
    kind: 'exclusive',
    starts_on: '2026-09-01',
    expires_on: '2027-02-20',
    signed_with: null,
    notes: null,
    ended_on: null,
    created_by: null,
    created_at: '2026-09-01T10:00:00Z',
    updated_at: '2026-09-01T10:00:00Z',
    offer_type: 'sale',
    listing_status: 'active',
    signed_with_name: null,
    ...values,
  };
}

const sale = { id: 'l-sale', offer_type: 'sale' as const, status: 'active' as const };
const rent = { id: 'l-rent', offer_type: 'rent' as const, status: 'reserved' as const };
const closed = { id: 'l-old', offer_type: 'sale' as const, status: 'closed' as const };

describe('openMandates (the header chip, FR-MAN-04)', () => {
  it('lists the open mandates of open listings, sale before rent', () => {
    const mandates = [
      mandate('m-rent', 'l-rent', { offer_type: 'rent', kind: 'non_exclusive', expires_on: null }),
      mandate('m-old', 'l-sale', { ended_on: '2026-08-31' }),
      mandate('m-sale', 'l-sale'),
    ];
    expect(openMandates(mandates).map((m) => m.id)).toEqual(['m-sale', 'm-rent']);
  });

  it('leaves out a closed listing whose mandate has not been ended yet', () => {
    expect(openMandates([mandate('m', 'l-old', { listing_status: 'closed' })])).toEqual([]);
  });
});

describe('mandatesByListing (the Договор section)', () => {
  it('gives each open listing its current mandate and its past ones, newest first', () => {
    const mandates = [
      mandate('m-3', 'l-sale', { starts_on: '2027-02-20' }),
      mandate('m-2', 'l-sale', { starts_on: '2026-09-01', ended_on: '2027-02-19' }),
      mandate('m-1', 'l-sale', { starts_on: '2026-03-01', ended_on: '2026-08-31' }),
    ];
    expect(mandatesByListing([rent, sale, closed], mandates)).toEqual([
      { listing: sale, current: mandates[0], past: [mandates[1], mandates[2]] },
      { listing: rent, current: null, past: [] },
    ]);
  });

  it('gives a closed listing no group', () => {
    expect(mandatesByListing([closed], [mandate('m', 'l-old', { ended_on: '2026-10-01' })])).toEqual([]);
  });
});
