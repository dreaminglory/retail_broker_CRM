import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';

let fake: FakeSupabase;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));

const { recordViewAction } = await import('./actions');

const ID = '11111111-1111-4111-8111-111111111111';

describe('recordViewAction', () => {
  beforeEach(() => {
    fake = createFakeSupabase({ role: 'broker' });
  });

  it('records through the RPC, then reads the list for the caller', async () => {
    const result = await recordViewAction('opportunity', ID);
    expect(result.success).toBe(true);
    expect(fake.rpcCalls).toEqual([{ fn: 'record_view', args: { p_entity_type: 'opportunity', p_entity_id: ID } }]);
    expect(fake.filters).toEqual(
      expect.arrayContaining([
        { table: 'recent_views', column: 'user_id', value: 'user-1' },
        { table: 'recent_views', column: 'agency_id', value: 'agency-1' },
      ]),
    );
  });

  it('refuses an unknown type or a malformed id without touching the database', async () => {
    expect((await recordViewAction('note', ID)).success).toBe(false);
    expect((await recordViewAction('contact', 'not-a-uuid')).success).toBe(false);
    expect(fake.touchedTables).toEqual([]);
  });

  it("returns the RPC's refusal instead of throwing (another agency's record)", async () => {
    fake = createFakeSupabase({ role: 'broker', rpcErrors: { record_view: { code: 'P0002', message: 'errors.not_found' } } });
    const result = await recordViewAction('contact', ID);
    expect(result.success).toBe(false);
  });
});
