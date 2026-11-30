import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MandateRepository } from './repository';

/** A query builder that records every filter and resolves to `rows`. */
function fakeDb(rows: unknown[]) {
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'is', 'order']) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    });
  }
  builder.maybeSingle = vi.fn(() => Promise.resolve({ data: rows[0] ?? null, error: null }));
  builder.then = (resolve: (value: unknown) => void) => resolve({ data: rows, error: null });
  const db = { from: vi.fn(() => builder) } as unknown as SupabaseClient;
  return { db, calls };
}

const row = (id: string, ended_on: string | null, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'exclusive',
  starts_on: '2026-09-01',
  expires_on: '2027-02-20',
  ended_on,
  listing: { offer_type: 'sale', status: 'active' },
  signer: { display_name: 'Иван Иванов' },
  ...extra,
});

describe('MandateRepository', () => {
  it("reads a property's mandates by agency and property, newest first, flattened", async () => {
    const { db, calls } = fakeDb([row('m2', null), row('m1', '2026-11-30')]);
    const mandates = await new MandateRepository(db).listForProperty('prop-1', 'agency-1');

    expect(calls).toContainEqual(['eq', 'agency_id', 'agency-1']);
    expect(calls).toContainEqual(['eq', 'property_id', 'prop-1']);
    expect(calls).toContainEqual(['order', 'starts_on', { ascending: false }]);
    expect(mandates.map((m) => [m.id, m.offer_type, m.listing_status, m.signed_with_name, m.ended_on])).toEqual([
      ['m2', 'sale', 'active', 'Иван Иванов', null],
      ['m1', 'sale', 'active', 'Иван Иванов', '2026-11-30'],
    ]);
    expect(mandates[0]).not.toHaveProperty('listing');
    expect(mandates[0]).not.toHaveProperty('signer');
  });

  it('reads a mandate without a party as signed with nobody', async () => {
    const { db } = fakeDb([row('m1', null, { signer: null })]);
    const [mandate] = await new MandateRepository(db).listForProperty('prop-1', 'agency-1');
    expect(mandate.signed_with_name).toBeNull();
  });

  it('finds one mandate by id within the agency', async () => {
    const { db, calls } = fakeDb([row('m1', null)]);
    const mandate = await new MandateRepository(db).findById('m1', 'agency-1');

    expect(calls).toContainEqual(['eq', 'agency_id', 'agency-1']);
    expect(calls).toContainEqual(['eq', 'id', 'm1']);
    expect(mandate?.id).toBe('m1');
  });
});
