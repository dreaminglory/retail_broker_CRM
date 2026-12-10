import { describe, expect, it, vi } from 'vitest';
import { createFakeSupabase, type FakeSupabase } from '@/test/fake-supabase';

let fake: FakeSupabase;

vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServer: async () => fake.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => Object.assign((key: string) => key, { has: () => true }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const { closeOpportunityAction, moveOpportunityStageAction, searchOpportunitiesQuickAction } = await import('./actions');

describe('searchOpportunitiesQuickAction', () => {
  it('reads through smart_list_opportunities, as the list does (one search rule)', async () => {
    fake = createFakeSupabase({ role: 'broker' });

    expect(await searchOpportunitiesQuickAction('Lozenets')).toEqual([]);
    expect(fake.touchedTables).toContain('rpc:smart_list_opportunities');
    expect(fake.touchedTables).not.toContain('opportunities');
  });

  it('skips a query under two characters', async () => {
    fake = createFakeSupabase({ role: 'broker' });

    expect(await searchOpportunitiesQuickAction('L')).toEqual([]);
    expect(fake.touchedTables.filter((t) => t.startsWith('rpc:'))).toEqual([]);
  });
});

describe('moveOpportunityStageAction and closeOpportunityAction (AD-084, O7)', () => {
  const DEAL = '11111111-1111-4111-8111-111111111111';
  const STAGE = '22222222-2222-4222-8222-222222222222';
  const ME = '33333333-3333-4333-8333-333333333333';
  const OTHER = '44444444-4444-4444-8444-444444444444';
  const moved = { id: DEAL, agency_id: 'agency-1', stage_id: STAGE, status: 'active' };

  function setup(role: string, owner: string | null, rpcErrors?: Record<string, { code?: string; message: string }>) {
    fake = createFakeSupabase({
      userId: ME,
      role,
      tables: {
        opportunities: { id: DEAL, assigned_to: owner, participants: [] },
        stages: [{ id: STAGE, sort_order: 4, is_terminal: true, terminal_type: 'won' }],
      },
      rpcData: { move_opportunity_stage: moved },
      rpcErrors,
    });
  }

  it('lets a broker move their own deal, through the RPC only', async () => {
    setup('broker', ME);

    const result = await moveOpportunityStageAction({ opportunity_id: DEAL, stage_id: STAGE });

    expect(result).toEqual({ success: true, data: { id: DEAL, stage_id: STAGE, status: 'active' } });
    expect(fake.rpcCalls).toEqual([
      { fn: 'move_opportunity_stage', args: { p_opportunity_id: DEAL, p_stage_id: STAGE, p_close: null } },
    ]);
    expect(fake.writes).toEqual([]);
  });

  it("refuses a broker on another broker's deal with the board key, before the RPC", async () => {
    setup('broker', OTHER);

    const result = await moveOpportunityStageAction({ opportunity_id: DEAL, stage_id: STAGE });

    expect(result).toMatchObject({ success: false, error: 'errors.board.not_owner' });
    expect(fake.rpcCalls).toEqual([]);
  });

  it("lets a manager move another broker's deal without reading it first", async () => {
    setup('manager', OTHER);

    const result = await moveOpportunityStageAction({ opportunity_id: DEAL, stage_id: STAGE });

    expect(result.success).toBe(true);
    expect(fake.touchedTables).toEqual(['rpc:move_opportunity_stage']);
  });

  it('sends the close for a terminal stage and refuses a lost close with no reason before any query', async () => {
    setup('manager', ME);
    expect(
      (await moveOpportunityStageAction({ opportunity_id: DEAL, stage_id: STAGE, close: { outcome: 'won' } })).success
    ).toBe(true);
    expect(fake.rpcCalls[0].args).toMatchObject({ p_close: { outcome: 'won' } });

    setup('manager', ME);
    const lost = await moveOpportunityStageAction({
      opportunity_id: DEAL,
      stage_id: STAGE,
      close: { outcome: 'lost', lost_reason: ' ' },
    });
    expect(lost).toMatchObject({ success: false, error: 'validation.lost_reason_required' });
    expect(fake.touchedTables).toEqual([]);
  });

  it("returns the RPC's key when it refuses", async () => {
    setup('manager', ME, { move_opportunity_stage: { code: 'P0001', message: 'errors.board.close_mismatch' } });

    const result = await moveOpportunityStageAction({
      opportunity_id: DEAL,
      stage_id: STAGE,
      close: { outcome: 'lost', lost_reason: 'x' },
    });

    expect(result).toMatchObject({ success: false, error: 'errors.board.close_mismatch' });
  });

  it('refuses input that is not a move', async () => {
    setup('manager', ME);
    expect((await moveOpportunityStageAction({ stage_id: STAGE })).success).toBe(false);
    expect(fake.touchedTables).toEqual([]);
  });

  it("closes through the RPC into the agency's first stage of the outcome", async () => {
    setup('broker', ME);
    const form = new FormData();
    form.set('outcome', 'won');

    const result = await closeOpportunityAction(DEAL, { success: false, error: '' }, form);

    expect(result.success).toBe(true);
    expect(fake.rpcCalls).toEqual([
      { fn: 'move_opportunity_stage', args: { p_opportunity_id: DEAL, p_stage_id: STAGE, p_close: { outcome: 'won', lost_reason: null } } },
    ]);
    expect(fake.writes).toEqual([]);
  });

  it("refuses closing another broker's deal for a broker, and allows an owner", async () => {
    setup('broker', OTHER);
    const form = new FormData();
    form.set('outcome', 'won');
    const refused = await closeOpportunityAction(DEAL, { success: false, error: '' }, form);
    expect(refused).toMatchObject({ success: false, error: 'errors.board.not_owner' });
    expect(fake.rpcCalls).toEqual([]);

    setup('owner', OTHER);
    expect((await closeOpportunityAction(DEAL, { success: false, error: '' }, form)).success).toBe(true);
  });
});
