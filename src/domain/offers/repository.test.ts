import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { OfferRepository } from './repository';

/** A query builder that records every filter and resolves to `rows`. */
function fakeDb(rows: unknown[]) {
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'order']) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: unknown) => void) => resolve({ data: rows, error: null });
  const db = { from: vi.fn(() => builder) } as unknown as SupabaseClient;
  return { db, calls };
}

const row = (id: string, amount: string) => ({ id, amount, status: 'pending', listing: { offer_type: 'sale', price: '235000.00' } });

describe('OfferRepository', () => {
  it("reads a deal's offers by agency and deal, newest first, with amounts as numbers", async () => {
    const { db, calls } = fakeDb([row('o2', '230000.00'), row('o1', '220000.00')]);
    const offers = await new OfferRepository(db).listForDeal('deal-1', 'agency-1');

    expect(calls).toContainEqual(['eq', 'agency_id', 'agency-1']);
    expect(calls).toContainEqual(['eq', 'opportunity_id', 'deal-1']);
    expect(calls).toContainEqual(['order', 'created_at', { ascending: false }]);
    expect(offers.map((o) => [o.id, o.amount, o.listing_price, o.offer_type])).toEqual([
      ['o2', 230000, 235000, 'sale'],
      ['o1', 220000, 235000, 'sale'],
    ]);
  });

  it("reads a property's offers by agency and property, with each deal's title", async () => {
    const { db, calls } = fakeDb([{ ...row('o1', '220000.00'), opportunity_id: 'd1', deal: { id: 'd1', title: 'Иван купува' } }]);
    const offers = await new OfferRepository(db).listForProperty('prop-1', 'agency-1');

    expect(calls).toContainEqual(['eq', 'agency_id', 'agency-1']);
    expect(calls).toContainEqual(['eq', 'property_id', 'prop-1']);
    expect(offers[0]).toMatchObject({ id: 'o1', amount: 220000, deal_title: 'Иван купува' });
    expect(offers[0]).not.toHaveProperty('deal');
  });
});
