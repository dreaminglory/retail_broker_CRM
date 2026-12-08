import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { MatchingService } from './service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function fakeDb(result: { data: unknown; error: unknown }) {
  const rpc = vi.fn().mockResolvedValue(result);
  return { db: { rpc } as unknown as SupabaseClient, rpc };
}

describe('MatchingService.countsForProperties', () => {
  it('asks match_counts once for the whole page and reads a missing property as 0 (AC-6)', async () => {
    const { db, rpc } = fakeDb({ data: [{ property_id: A, buyers: 4 }], error: null });
    const counts = await new MatchingService(db).countsForProperties([A, B, A]);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('match_counts', { p_property_ids: [A, B] });
    expect(counts).toEqual({ [A]: 4, [B]: 0 });
  });

  it('makes no call for an empty page', async () => {
    const { db, rpc } = fakeDb({ data: [], error: null });
    expect(await new MatchingService(db).countsForProperties([])).toEqual({});
    expect(rpc).not.toHaveBeenCalled();
  });

  it('refuses more than a page of ids before calling', async () => {
    const { db, rpc } = fakeDb({ data: [], error: null });
    const ids = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    await expect(new MatchingService(db).countsForProperties(ids)).rejects.toMatchObject({ code: 'validation.failed' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('turns a database error into errors.loadFailed', async () => {
    const { db } = fakeDb({ data: null, error: { message: 'boom' } });
    await expect(new MatchingService(db).countsForProperties([A])).rejects.toMatchObject({ code: 'errors.loadFailed' });
  });
});
