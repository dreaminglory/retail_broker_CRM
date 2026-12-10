import { beforeAll, expect, it, vi } from 'vitest';
import { describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';

// Today reads the agency timezone through the request's Supabase client; the seed uses Sofia.
vi.mock('@/domain/agencies/settings', () => ({
  getAgencySettings: async () => ({ timezone: 'Europe/Sofia', default_currency: 'EUR' }),
}));

const { loadTodayScreenData } = await import('./today-data');

const SOFIA = 'Europe/Sofia';

/**
 * When Today shows "Най-важно сега" and a picked day (spec work-views rules 7 and 9): mine on
 * today only. The seed gives the broker overdue tasks and waiting inquiries, so the card has an
 * item; it gives the broker a task on each of the next six days.
 */
describeServices('loadTodayScreenData against the local stack (work-views)', () => {
  let broker: TestSession;
  let manager: TestSession;
  const today = agencyDateKey(SOFIA);
  const inTwoDays = addDaysToKey(today, 2);

  const ctx = (session: TestSession, role: string) => ({
    supabase: session.db,
    userId: session.userId,
    agencyId: session.agencyId,
    role,
  });

  beforeAll(async () => {
    [broker, manager] = await Promise.all([signInAs('broker@alpha.bg'), signInAs('manager@alpha.bg')]);
  });

  it("shows the broker's own card on today, with no picked day", async () => {
    const data = await loadTodayScreenData(ctx(broker, 'broker'));

    expect(data.scope).toBe('mine');
    expect(data.week.selected).toBe(today);
    expect(data.dayTasks).toBeNull();
    expect(data.mostImportant).not.toBeNull();
    const item = data.mostImportant!.item;
    expect('assigned_to' in item && item.assigned_to).toBe(broker.userId);
  });

  it('hides the card on a picked future day and loads that day instead of Днес', async () => {
    const data = await loadTodayScreenData(ctx(broker, 'broker'), undefined, inTwoDays);

    expect(data.week.selected).toBe(inTwoDays);
    expect(data.mostImportant).toBeNull();
    expect(data.dayTasks?.length).toBeGreaterThan(0);
    for (const task of data.dayTasks!) {
      expect(agencyDateKey(SOFIA, new Date(task.due_at!))).toBe(inTwoDays);
      expect(task.assigned_to).toBe(broker.userId);
    }
  });

  it('hides the card in Agency scope', async () => {
    const data = await loadTodayScreenData(ctx(manager, 'manager'), 'agency');

    expect(data.scope).toBe('agency');
    expect(data.mostImportant).toBeNull();
  });

  it("narrows Agency scope to one member with ?broker=, and the counts equal Табло's workload row (AC-7)", async () => {
    const { ReportService } = await import('@/domain/reports/service');
    const rows = await new ReportService(manager.db).workloadToday();
    const data = await loadTodayScreenData(ctx(manager, 'manager'), 'agency', undefined, broker.userId);
    const row = rows.find((r) => r.memberId === broker.userId)!;

    expect(data.broker).toBe(broker.userId);
    expect(data.overdue.length).toBe(row.overdue);
    expect(data.dueToday.length).toBe(row.dueToday);
    expect(data.atRisk.length).toBe(row.noNextAction);
    for (const task of [...data.overdue, ...data.dueToday]) expect(task.assigned_to).toBe(broker.userId);
  });

  it('ignores ?broker= outside Agency scope and a malformed one inside it', async () => {
    expect((await loadTodayScreenData(ctx(manager, 'manager'), undefined, undefined, broker.userId)).broker).toBeNull();
    expect((await loadTodayScreenData(ctx(broker, 'broker'), 'agency', undefined, manager.userId)).broker).toBeNull();
    expect((await loadTodayScreenData(ctx(manager, 'manager'), 'agency', undefined, 'not-an-id')).broker).toBeNull();
  });

  it("keeps a broker who asks for Agency scope on their own work, card included", async () => {
    const data = await loadTodayScreenData(ctx(broker, 'broker'), 'agency');

    expect(data.scope).toBe('mine');
    expect(data.mostImportant).not.toBeNull();
  });
});
