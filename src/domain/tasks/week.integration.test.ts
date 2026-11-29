import { beforeAll, expect, it } from 'vitest';
import { describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { agencyDateKey, agencyDayRange } from '@/lib/time/agency-day';
import { TaskService } from './service';

const SOFIA = 'Europe/Sofia';

/** The week strip's dots (spec work-views rule 9, AC-3, plan answer 3). */
describeServices('TaskService.listWeek against the local stack', () => {
  let broker: TestSession;
  let manager: TestSession;
  const today = agencyDateKey(SOFIA);
  const window = agencyDayRange(today, SOFIA, 7);

  beforeAll(async () => {
    [broker, manager] = await Promise.all([signInAs('broker@alpha.bg'), signInAs('manager@alpha.bg')]);
  });

  async function pendingInWindow(session: TestSession, assignedTo?: string) {
    let query = session.db
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('agency_id', session.agencyId)
      .eq('status', 'pending')
      .gte('due_at', window.from)
      .lt('due_at', window.before);
    if (assignedTo) query = query.eq('assigned_to', assignedTo);
    const { count, error } = await query;
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  const total = (days: { count: number }[]) => days.reduce((sum, day) => sum + day.count, 0);

  /**
   * `read`'s total and the direct count, from a moment the count was the same before and after:
   * other suites add and remove Alpha tasks during a full run.
   */
  async function settled(read: () => Promise<{ date: string; count: number }[]>, session: TestSession, assignedTo?: string) {
    for (let attempt = 0; ; attempt++) {
      const before = await pendingInWindow(session, assignedTo);
      const days = await read();
      const after = await pendingInWindow(session, assignedTo);
      if (before === after || attempt === 4) return { days, expected: after };
    }
  }

  it("gives the broker's pending tasks per day for seven days from today, the seeded days among them", async () => {
    const service = new TaskService(broker.db, { timezone: SOFIA });
    const { days, expected } = await settled(() => service.listWeek(broker.agencyId, today, broker.userId), broker, broker.userId);

    expect(days.map((day) => day.date)[0]).toBe(today);
    expect(days).toHaveLength(7);
    expect(total(days)).toBe(expected);
    // The seed gives the broker a task on each of the next six days.
    expect(days.slice(1).filter((day) => day.count > 0).length).toBeGreaterThanOrEqual(5);
  });

  it("counts the whole agency in Agency scope, the manager's own in Mine", async () => {
    const service = new TaskService(manager.db, { timezone: SOFIA });
    const agency = await settled(() => service.listWeek(manager.agencyId, today), manager);
    const mine = await settled(() => service.listWeek(manager.agencyId, today, manager.userId), manager, manager.userId);

    expect(total(agency.days)).toBe(agency.expected);
    expect(total(mine.days)).toBe(mine.expected);
    expect(total(agency.days)).toBeGreaterThan(total(mine.days));
  });

  it("never counts another agency's tasks", async () => {
    const beta = await signInAs('broker@beta.bg');
    const days = await new TaskService(manager.db, { timezone: SOFIA }).listWeek(beta.agencyId, today);
    expect(total(days)).toBe(0);
  });
});
