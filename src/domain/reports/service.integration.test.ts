import { beforeAll, expect, it } from 'vitest';
import { describeServices, signInAs, type TestSession } from '@/test/supabase-test-client';
import { addDaysToKey, agencyDateKey } from '@/lib/time/agency-day';
import { ReportService } from './service';

const TZ = 'Europe/Sofia';

/**
 * ReportService.dashboard against the local stack (manager-insight, AD-083): the owner sees the
 * agency and may narrow to a broker; a broker is forced to their own figures whatever id they
 * pass. Other suites write Alpha's rows meanwhile, always dated now, so every load reads a span
 * that ends yesterday-or-earlier (the last day of last month) and compares figures between loads
 * rather than fixed numbers.
 */
describeServices('ReportService.dashboard against the local stack', () => {
  // The last day of last month: no suite writes into it while these run.
  const today = addDaysToKey(`${agencyDateKey(TZ).slice(0, 7)}-01`, -1);
  let owner: TestSession;
  let broker: TestSession;
  let broker2: TestSession;
  let beta: TestSession;

  beforeAll(async () => {
    [owner, broker, broker2, beta] = await Promise.all([
      signInAs('owner@alpha.bg'),
      signInAs('broker@alpha.bg'),
      signInAs('broker2@alpha.bg'),
      signInAs('owner@beta.bg'),
    ]);
  });

  const dashboard = (s: TestSession, broker_?: string) =>
    new ReportService(s.db).dashboard(s.agencyId, { period: 'year', broker: broker_ }, today);

  it('returns the five tiles, 12 months, a 5-step funnel and sources that add up to the new inquiries', async () => {
    const d = await dashboard(owner);
    expect(d.span.to).toBe(today);
    expect(Object.keys(d.tiles)).toEqual(['won', 'wonValue', 'newInquiries', 'viewings', 'speed']);
    expect(d.wonByMonth).toHaveLength(12);
    expect(d.wonByMonth[11].month).toBe(`${today.slice(0, 7)}-01`);
    expect(d.funnel.steps.map((s) => s.step)).toEqual(['created', 'viewing', 'offer', 'deposit', 'won']);
    const deals = d.funnel.steps.map((s) => s.deals);
    expect([...deals].sort((a, b) => b - a)).toEqual(deals); // never rises
    expect(d.sources.total).toBe(d.tiles.newInquiries.value);
  });

  it('a broker is forced to their own figures, whoever they ask for', async () => {
    const own = await dashboard(broker, broker.userId);
    const none = await dashboard(broker);
    const other = await dashboard(broker, broker2.userId);
    expect(none.tiles).toEqual(own.tiles);
    expect(other.tiles).toEqual(own.tiles);
    expect(other.funnel).toEqual(own.funnel);
    expect(other.sources).toEqual(own.sources);
  });

  it('the owner can narrow to one broker, who never has more than the agency', async () => {
    const all = await dashboard(owner);
    const one = await dashboard(owner, broker.userId);
    expect(one.tiles.newInquiries.value).toBeLessThanOrEqual(all.tiles.newInquiries.value!);
    expect(one.tiles.won.value).toBeLessThanOrEqual(all.tiles.won.value!);
    // The owner's view of that broker is what the broker sees of themselves.
    const own = await dashboard(broker);
    expect(one.tiles).toEqual(own.tiles);
    expect(one.funnel).toEqual(own.funnel);
  });

  it("another agency's broker id narrows nothing: Beta's owner never sees Alpha's rows", async () => {
    const asBeta = await dashboard(beta, broker.userId);
    expect(asBeta.sources.total).toBe(0);
    expect(asBeta.tiles.won.value).toBe(0);
  });
});
