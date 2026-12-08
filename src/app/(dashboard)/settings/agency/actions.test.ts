import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';

let fake: FakeSupabase;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

const { updateAgencyProfileAction } = await import('./actions');

const AGENCY = 'agency-1';
const input = { name: 'Alpha Имоти', timezone: 'Europe/Sofia', logo_path: null };

describe('updateAgencyProfileAction (FR-SET-07)', () => {
  beforeEach(() => {
    fake = createFakeSupabase({ role: 'owner', agencyId: AGENCY, tables: { agencies: { id: AGENCY, name: 'Old', settings: {}, logo_path: null } } });
  });

  it('saves through the owner-only RPC', async () => {
    const result = await updateAgencyProfileAction(input);
    expect(result.success).toBe(true);
    expect(fake.rpcCalls).toEqual([
      { fn: 'update_agency_profile', args: { p_name: 'Alpha Имоти', p_timezone: 'Europe/Sofia', p_logo_path: null } },
    ]);
  });

  it.each(['manager', 'broker'])('refuses a %s before touching the database', async (role) => {
    fake = createFakeSupabase({ role });
    const result = await updateAgencyProfileAction(input);
    expect(result).toMatchObject({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).toEqual([]);
  });

  it("refuses a logo outside the agency's folder", async () => {
    const result = await updateAgencyProfileAction({ ...input, logo_path: 'agency-2/logo.png' });
    expect(result.success).toBe(false);
    expect(fake.rpcCalls).toEqual([]);
  });

  it('refuses a 1-character name', async () => {
    const result = await updateAgencyProfileAction({ ...input, name: 'A' });
    expect(result.success).toBe(false);
    expect(fake.rpcCalls).toEqual([]);
  });
});
