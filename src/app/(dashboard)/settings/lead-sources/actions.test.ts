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

const { createLeadSourceAction, updateLeadSourceAction, deactivateLeadSourceAction, reorderLeadSourcesAction } = await import('./actions');

const SOURCE_ID = '22222222-2222-4222-8222-222222222222';

function sourceForm(name: string) {
  const formData = new FormData();
  formData.set('name', name);
  formData.set('channel', 'portal');
  return formData;
}

describe('lead source actions (AD-045)', () => {
  beforeEach(() => {
    fake = createFakeSupabase({ role: 'broker' });
  });

  it('refuses a broker creating a lead source, without touching lead_sources', async () => {
    const result = await createLeadSourceAction({ success: true, data: undefined }, sourceForm('imot.bg'));

    expect(result).toEqual({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).not.toContain('lead_sources');
  });

  it('lets an owner create a lead source', async () => {
    fake = createFakeSupabase({ role: 'owner' });

    const result = await createLeadSourceAction({ success: true, data: undefined }, sourceForm('imot.bg'));

    expect(result).toEqual({ success: true, data: undefined });
    expect(fake.touchedTables).toContain('lead_sources');
  });

  it('refuses a broker editing a lead source', async () => {
    const result = await updateLeadSourceAction(SOURCE_ID, { success: true, data: undefined }, sourceForm('Renamed'));

    expect(result).toEqual({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).not.toContain('lead_sources');
  });

  it('refuses a broker deactivating a lead source', async () => {
    const result = await deactivateLeadSourceAction(SOURCE_ID);

    expect(result).toEqual({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).not.toContain('lead_sources');
  });

  it('refuses a broker reordering lead sources, without touching lead_sources', async () => {
    const result = await reorderLeadSourcesAction([SOURCE_ID]);

    expect(result).toEqual({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).not.toContain('lead_sources');
    expect(fake.rpcCalls).toEqual([]);
  });
});

describe('reorderLeadSourcesAction (FR-SRC-03)', () => {
  const OTHER_ID = '33333333-3333-4333-8333-333333333333';
  const BETA_ID = '44444444-4444-4444-8444-444444444444';

  beforeEach(() => {
    fake = createFakeSupabase({ role: 'manager' });
  });

  it('saves the whole order in one database call, so it is all or nothing', async () => {
    const result = await reorderLeadSourcesAction([OTHER_ID, SOURCE_ID]);

    expect(result).toEqual({ success: true, data: undefined });
    expect(fake.rpcCalls).toEqual([{ fn: 'reorder_lead_sources', args: { p_ids: [OTHER_ID, SOURCE_ID] } }]);
    expect(fake.writes).toEqual([]);
  });

  it("passes on the database's refusal of an id from another agency", async () => {
    fake = createFakeSupabase({
      role: 'manager',
      rpcErrors: { reorder_lead_sources: { code: 'P0001', message: 'errors.not_found' } },
    });
    const result = await reorderLeadSourcesAction([SOURCE_ID, BETA_ID]);

    expect(result).toEqual({ success: false, error: 'errors.not_found' });
  });

  it('refuses the same id twice before calling the database', async () => {
    const result = await reorderLeadSourcesAction([SOURCE_ID, SOURCE_ID]);

    expect(result.success).toBe(false);
    expect(fake.rpcCalls).toEqual([]);
  });
});
