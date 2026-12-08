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
    const result = await reorderLeadSourcesAction([{ id: SOURCE_ID, sort_order: 0 }]);

    expect(result).toEqual({ success: false, error: 'errors.forbidden' });
    expect(fake.touchedTables).not.toContain('lead_sources');
  });
});

describe('reorderLeadSourcesAction (FR-SRC-03)', () => {
  const OTHER_ID = '33333333-3333-4333-8333-333333333333';
  const BETA_ID = '44444444-4444-4444-8444-444444444444';

  beforeEach(() => {
    fake = createFakeSupabase({
      role: 'manager',
      tables: { lead_sources: [{ id: SOURCE_ID }, { id: OTHER_ID }] },
    });
  });

  it("saves the new order for the caller's agency", async () => {
    const result = await reorderLeadSourcesAction([
      { id: OTHER_ID, sort_order: 0 },
      { id: SOURCE_ID, sort_order: 1 },
    ]);

    expect(result).toEqual({ success: true, data: undefined });
    expect(fake.writes).toEqual([
      { table: 'lead_sources', op: 'update', values: { sort_order: 0 } },
      { table: 'lead_sources', op: 'update', values: { sort_order: 1 } },
    ]);
    expect(fake.filters).toContainEqual({ table: 'lead_sources', column: 'agency_id', value: 'agency-1' });
  });

  it('refuses an id from another agency, writing nothing', async () => {
    const result = await reorderLeadSourcesAction([
      { id: SOURCE_ID, sort_order: 0 },
      { id: BETA_ID, sort_order: 1 },
    ]);

    expect(result).toEqual({ success: false, error: 'errors.not_found' });
    expect(fake.writes).toEqual([]);
  });

  it('refuses the same id twice', async () => {
    const result = await reorderLeadSourcesAction([
      { id: SOURCE_ID, sort_order: 0 },
      { id: SOURCE_ID, sort_order: 1 },
    ]);

    expect(result.success).toBe(false);
    expect(fake.writes).toEqual([]);
  });
});
