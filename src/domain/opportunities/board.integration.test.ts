import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRowCleanup, describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { OpportunityService } from './service';

const TZ = 'Europe/Sofia';

// The deal board and the deal page's close (manager-insight, AD-084) against the local stack. Every
// test makes its own deals (a unique title) and asserts only on them: other suites write Alpha's data.
describeServices('Deal board service against the local stack', () => {
  const cleanup = createRowCleanup();
  let broker: TestSession;
  let manager: TestSession;
  let brokerService: OpportunityService;
  let managerService: OpportunityService;
  let openStages: { id: string; name: string; sort_order: number }[];
  let terminal: { id: string; terminal_type: string; sort_order: number }[];

  beforeAll(async () => {
    [broker, manager] = await Promise.all([signInAs('broker@alpha.bg'), signInAs('manager@alpha.bg')]);
    brokerService = new OpportunityService(broker.db);
    managerService = new OpportunityService(manager.db);
    const { data } = await broker.db
      .from('stages')
      .select('id, name, sort_order, is_terminal, terminal_type')
      .eq('agency_id', broker.agencyId)
      .order('sort_order');
    openStages = (data ?? []).filter((s) => !s.is_terminal);
    terminal = (data ?? []).filter((s) => s.is_terminal) as typeof terminal;
  });

  afterAll(() => cleanup.run());

  async function makeDeal(session: TestSession, title: string, extra: { expected_value?: number } = {}) {
    const deal = await new OpportunityService(session.db).create(session.agencyId, session.userId, {
      title,
      type: 'buyer',
      stage_id: openStages[0].id,
      assigned_to: session.userId,
      ...extra,
    });
    cleanup.track('opportunities', deal.id);
    return deal;
  }

  const firstOf = (type: string) => terminal.filter((s) => s.terminal_type === type).sort((a, b) => a.sort_order - b.sort_order)[0];

  it('closes as won, lost and nurture into the first terminal stage of the outcome, with status and dates', async () => {
    const won = await brokerService.close((await makeDeal(broker, `Close won ${crypto.randomUUID()}`)).id, broker.agencyId, { outcome: 'won' });
    expect(won).toMatchObject({ status: 'won', stage_id: firstOf('won').id, lost_reason: null });
    expect(won.closed_at).not.toBeNull();

    const lost = await brokerService.close((await makeDeal(broker, `Close lost ${crypto.randomUUID()}`)).id, broker.agencyId, {
      outcome: 'lost',
      lost_reason: 'Bought elsewhere',
    });
    expect(lost).toMatchObject({ status: 'lost', stage_id: firstOf('lost').id, lost_reason: 'Bought elsewhere' });

    const nurture = await brokerService.close((await makeDeal(broker, `Close nurture ${crypto.randomUUID()}`)).id, broker.agencyId, {
      outcome: 'nurture',
    });
    expect(nurture).toMatchObject({ status: 'nurture', stage_id: firstOf('nurture').id });
  });

  it("refuses another broker's deal with the RPC's key, and lets a manager move and close it", async () => {
    const mine = await makeDeal(manager, `Manager deal ${crypto.randomUUID()}`);

    await expect(brokerService.moveStage(mine.id, broker.agencyId, openStages[1].id)).rejects.toMatchObject({
      code: 'errors.board.not_owner',
    });
    await expect(brokerService.close(mine.id, broker.agencyId, { outcome: 'won' })).rejects.toMatchObject({
      code: 'errors.board.not_owner',
    });

    const theirs = await makeDeal(broker, `Broker deal ${crypto.randomUUID()}`);
    const moved = await managerService.moveStage(theirs.id, manager.agencyId, openStages[1].id);
    expect(moved.stage_id).toBe(openStages[1].id);
    const closed = await managerService.close(theirs.id, manager.agencyId, { outcome: 'won' });
    expect(closed.status).toBe('won');
  });

  it('moves between open stages, and refuses a mismatched or reasonless close and a closed deal', async () => {
    const deal = await makeDeal(broker, `Move ${crypto.randomUUID()}`);

    expect((await brokerService.moveStage(deal.id, broker.agencyId, openStages[1].id)).stage_id).toBe(openStages[1].id);
    await expect(
      brokerService.moveStage(deal.id, broker.agencyId, firstOf('lost').id, { outcome: 'won' })
    ).rejects.toMatchObject({ code: 'errors.board.close_mismatch' });
    await expect(
      brokerService.moveStage(deal.id, broker.agencyId, firstOf('lost').id, { outcome: 'lost', lost_reason: ' ' })
    ).rejects.toMatchObject({ code: 'errors.board.reason_required' });
    expect((await brokerService.getById(deal.id, broker.agencyId))!.status).toBe('active');

    await brokerService.moveStage(deal.id, broker.agencyId, firstOf('won').id, { outcome: 'won' });
    await expect(brokerService.moveStage(deal.id, broker.agencyId, openStages[0].id)).rejects.toMatchObject({
      code: 'errors.board.closed',
    });
  });

  it('reactivates a deal closed from the deal page', async () => {
    const deal = await makeDeal(broker, `Reopen ${crypto.randomUUID()}`);
    await brokerService.close(deal.id, broker.agencyId, { outcome: 'lost', lost_reason: 'Went quiet' });

    const reopened = await brokerService.reactivate(deal.id, broker.agencyId);

    expect(reopened).toMatchObject({ status: 'active', closed_at: null, lost_reason: null });
  });

  it('shows the list\'s active deals in the stage columns with count, sum and order (AC-1)', async () => {
    const tag = crypto.randomUUID();
    const a = await makeDeal(broker, `Board ${tag} a`, { expected_value: 100000 });
    const b = await makeDeal(broker, `Board ${tag} b`, { expected_value: 50000.5 });
    const c = await makeDeal(broker, `Board ${tag} c`);
    await brokerService.moveStage(c.id, broker.agencyId, openStages[1].id);
    const closed = await makeDeal(broker, `Board ${tag} closed`);
    await brokerService.close(closed.id, broker.agencyId, { outcome: 'won' });

    const filters = { search: `Board ${tag}` };
    const board = await brokerService.boardPage(broker.agencyId, filters, TZ);
    const list = await brokerService.listPage(broker.agencyId, { ...filters, status: 'active' });

    const cards = board.columns.flatMap((col) => col.cards).filter((card) => card.title.startsWith(`Board ${tag}`));
    expect(cards.map((card) => card.id).sort()).toEqual(list.rows.map((row) => row.id).sort());
    expect(cards.map((card) => card.id).sort()).toEqual([a.id, b.id, c.id].sort());

    const first = board.columns.find((col) => col.stageId === openStages[0].id)!;
    expect(first.cards.filter((card) => card.id === a.id || card.id === b.id).map((card) => card.value).sort((x, y) => (x ?? 0) - (y ?? 0))).toEqual([50000.5, 100000]);
    expect(first.count).toBe(first.cards.length);
    expect(first.sum).toBeCloseTo(first.cards.reduce((sum, card) => sum + (card.value ?? 0), 0));
    // Every deal here has no pending task, so each is "none".
    expect(cards.every((card) => card.state === 'none')).toBe(true);

    // The closed deal sits on its terminal drop target, not in an open column.
    const won = board.terminals.find((t) => t.stageId === firstOf('won').id)!;
    expect(won.cards.map((card) => card.id)).toContain(closed.id);
    expect(board.columns.flatMap((col) => col.cards.map((card) => card.id))).not.toContain(closed.id);
  });
});
