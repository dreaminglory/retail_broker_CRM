import { describe, expect, it } from 'vitest';
import { chipOffer, chipOfferByDeal, isExpired, offerRows, offersByDeal, offersByProperty, pendingOffer } from './chain';
import type { OfferWithListing } from './types';

const TODAY = '2026-11-30';

function offer(id: string, patch: Partial<OfferWithListing> = {}): OfferWithListing {
  return {
    id,
    agency_id: 'a',
    opportunity_id: 'deal',
    property_id: 'p1',
    listing_id: 'l1',
    parent_id: null,
    side: 'client',
    amount: 220000,
    valid_until: null,
    conditions: null,
    status: 'pending',
    decided_at: null,
    deposit_amount: null,
    deposit_paid_on: null,
    preliminary_contract_on: null,
    created_by: null,
    created_at: `2026-11-2${id.slice(-1)}T10:00:00Z`,
    updated_at: '2026-11-29T10:00:00Z',
    offer_type: 'sale',
    listing_price: 235000,
    ...patch,
  };
}

describe('isExpired', () => {
  it('is past valid_until only, on the agency day: the last valid day still counts', () => {
    expect(isExpired(offer('o1', { valid_until: '2026-11-29' }), TODAY)).toBe(true);
    expect(isExpired(offer('o1', { valid_until: TODAY }), TODAY)).toBe(false);
    expect(isExpired(offer('o1', { valid_until: '2026-12-01' }), TODAY)).toBe(false);
    expect(isExpired(offer('o1'), TODAY)).toBe(false);
  });

  it('applies to a pending offer only: a decided one keeps its status', () => {
    expect(isExpired(offer('o1', { valid_until: '2026-11-01', status: 'accepted' }), TODAY)).toBe(false);
    expect(isExpired(offer('o1', { valid_until: '2026-11-01', status: 'countered' }), TODAY)).toBe(false);
  });
});

describe('offerRows', () => {
  it('keeps the order given (newest first) and shows the difference from the asking price', () => {
    const rows = offerRows([offer('o2', { amount: 230000, side: 'owner' }), offer('o1', { status: 'countered' })], TODAY);
    expect(rows.map((r) => [r.offer.id, r.difference, r.differencePercent])).toEqual([
      ['o2', -5000, -2.1],
      ['o1', -15000, -6.4],
    ]);
  });

  it('marks the pending offer as the one that takes actions, and an expired one', () => {
    const rows = offerRows([offer('o2', { valid_until: '2026-11-28' }), offer('o1', { status: 'countered' })], TODAY);
    expect(rows.map((r) => [r.offer.id, r.actionable, r.expired])).toEqual([
      ['o2', true, true],
      ['o1', false, false],
    ]);
  });

  it('has no difference without an asking price, and an offer above it is positive', () => {
    expect(offerRows([offer('o1', { listing_price: 0 })], TODAY)[0].difference).toBeNull();
    expect(offerRows([offer('o1', { amount: 240000 })], TODAY)[0]).toMatchObject({ difference: 5000, differencePercent: 2.1 });
  });
});

describe('pendingOffer', () => {
  it('is the pending offer, or null so "Нова оферта" shows', () => {
    expect(pendingOffer([offer('o2'), offer('o1', { status: 'countered' })])?.id).toBe('o2');
    expect(pendingOffer([offer('o1', { status: 'rejected' })])).toBeNull();
    expect(pendingOffer([])).toBeNull();
  });
});

describe('offersByProperty', () => {
  it('puts a counter before the offer it answers when both have the same time (one transaction)', () => {
    const at = '2026-11-29T10:00:00Z';
    const grouped = offersByProperty([
      offer('o1', { created_at: at }),
      offer('o2', { created_at: at, parent_id: 'o1', side: 'owner' }),
      offer('o3', { created_at: at, parent_id: 'o2' }),
    ]);
    expect(grouped.get('p1')?.map((o) => o.id)).toEqual(['o3', 'o2', 'o1']);
  });

  it("groups a deal's offers per property in the order given", () => {
    const grouped = offersByProperty([offer('o3', { property_id: 'p2' }), offer('o2'), offer('o1')]);
    expect(grouped.get('p1')?.map((o) => o.id)).toEqual(['o2', 'o1']);
    expect(grouped.get('p2')?.map((o) => o.id)).toEqual(['o3']);
  });
});

describe('chipOffer', () => {
  it('is the latest pending or accepted offer ("Оферта € 228 000"), else none', () => {
    expect(chipOffer([offer('o3', { status: 'rejected' }), offer('o2', { status: 'accepted', amount: 228000 }), offer('o1')])?.id).toBe('o2');
    expect(chipOffer([offer('o1', { status: 'withdrawn' })])).toBeNull();
  });
});

describe('chipOfferByDeal', () => {
  it("is each deal's chip offer on a property's Купувачи tab, from offers newest first", () => {
    const chips = chipOfferByDeal([
      offer('o4', { opportunity_id: 'd2', status: 'rejected' }),
      offer('o3', { opportunity_id: 'd1', amount: 228000 }),
      offer('o2', { opportunity_id: 'd1', status: 'countered' }),
      offer('o1', { opportunity_id: 'd3', status: 'accepted' }),
    ]);
    expect(Object.fromEntries(Object.entries(chips).map(([deal, o]) => [deal, o.id]))).toEqual({ d1: 'o3', d3: 'o1' });
  });
});

describe('offersByDeal', () => {
  it("groups a property's offers per deal, newest first, keeping the deals in the order of their latest offer", () => {
    const grouped = offersByDeal([
      offer('o3', { opportunity_id: 'd2' }),
      offer('o2', { opportunity_id: 'd1' }),
      offer('o1', { opportunity_id: 'd2', status: 'countered' }),
    ]);
    expect([...grouped.entries()].map(([deal, list]) => [deal, list.map((o) => o.id)])).toEqual([
      ['d2', ['o3', 'o1']],
      ['d1', ['o2']],
    ]);
  });
});
