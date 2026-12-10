import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { ReportService } from './service';

type Args = { p_from?: string; p_to?: string; p_broker?: string | null; p_months?: number; p_today?: string };

/** An rpc stub: the current span (from 2026-11-01) and the comparison (from 2026-10-01) differ. */
function fakeDb(overrides: { current?: Record<string, unknown>; previous?: Record<string, unknown> } = {}) {
  const calls: { fn: string; args: Args }[] = [];
  const rpc = vi.fn((fn: string, args: Args) => {
    calls.push({ fn, args });
    const isCurrent = args.p_from === '2026-11-01';
    const data = {
      report_kpis: [
        {
          won_count: 5, won_value: 500000, won_without_value: 1, new_inquiries: 40, viewings_done: 20,
          median_speed_seconds: 600, uncontacted: 2, ...(isCurrent ? overrides.current : { won_count: 4, won_value: 400000, new_inquiries: 50, viewings_done: 10, median_speed_seconds: 1200, ...overrides.previous }),
        },
      ],
      report_won_by_month: [{ month: '2026-11-01', won_count: 5, won_value: 500000, won_without_value: 1 }],
      report_funnel: ['created', 'viewing', 'offer', 'deposit', 'won'].map((step, i) => ({ step, step_order: i + 1, deals: [10, 8, 4, 2, 1][i] })),
      report_sources: [{ source_id: null, source_name: null, inquiries: 40, became_deal: 4 }],
    }[fn];
    return Promise.resolve({ data, error: null });
  });
  return { db: { rpc } as unknown as SupabaseClient, calls };
}

describe('ReportService.dashboard', () => {
  it('returns tiles with deltas, and the three blocks, for the period', async () => {
    const { db } = fakeDb();
    const d = await new ReportService(db).dashboard('agency', { period: 'month' }, '2026-11-23');

    expect(d.span).toEqual({ from: '2026-11-01', to: '2026-11-23' });
    expect(d.comparison).toEqual({ from: '2026-10-01', to: '2026-10-23' });
    expect(d.tiles.won.value).toBe(5);
    expect(d.tiles.won.delta).toEqual({ kind: 'difference', direction: 'up', value: 1, tone: 'good' });
    expect(d.tiles.wonValue.delta).toEqual({ kind: 'percent', direction: 'up', value: 25, tone: 'good' });
    expect(d.tiles.wonValue.withoutValue).toBe(1);
    expect(d.tiles.newInquiries.delta).toMatchObject({ kind: 'percent', direction: 'down', value: -20, tone: 'bad' });
    expect(d.tiles.viewings.delta).toMatchObject({ kind: 'percent', value: 100 });
    // Speed: lower is better, so a faster callback is good.
    expect(d.tiles.speed).toMatchObject({ value: 600, uncontacted: 2 });
    expect(d.tiles.speed.delta).toMatchObject({ direction: 'down', value: -50, tone: 'good' });
    expect(d.wonByMonth).toEqual([{ month: '2026-11-01', wonCount: 5, wonValue: 500000, wonWithoutValue: 1 }]);
    expect(d.funnel.steps[1]).toMatchObject({ step: 'viewing', deals: 8, ofPrevious: 0.8 });
    expect(d.sources.rows[0]).toMatchObject({ inquiries: 40, share: 1, becameDeal: 4 });
  });

  it('passes the span, the broker and the agency today to every function', async () => {
    const { db, calls } = fakeDb();
    const broker = '11111111-1111-4111-8111-111111111111';
    await new ReportService(db).dashboard('agency', { period: 'month', broker }, '2026-11-23');

    expect(calls).toHaveLength(5);
    const by = (fn: string) => calls.filter((c) => c.fn === fn).map((c) => c.args);
    expect(by('report_kpis')).toEqual(
      expect.arrayContaining([
        { p_from: '2026-11-01', p_to: '2026-11-23', p_broker: broker },
        { p_from: '2026-10-01', p_to: '2026-10-23', p_broker: broker },
      ]),
    );
    expect(by('report_won_by_month')).toEqual([{ p_months: 12, p_broker: broker, p_today: '2026-11-23' }]);
    expect(by('report_funnel')).toEqual([{ p_from: '2026-11-01', p_to: '2026-11-23', p_broker: broker }]);
  });

  it('passes null for "all brokers"', async () => {
    const { db, calls } = fakeDb();
    await new ReportService(db).dashboard('agency', { period: 'week' }, '2026-11-25');
    expect(calls.every((c) => c.args.p_broker === null)).toBe(true);
  });

  it('shows no change when the comparison is 0 or the speed has no data', async () => {
    const { db } = fakeDb({ previous: { won_count: 0, median_speed_seconds: null } });
    const d = await new ReportService(db).dashboard('agency', { period: 'month' }, '2026-11-23');
    expect(d.tiles.won.delta).toEqual({ kind: 'none' });
    expect(d.tiles.speed.delta).toEqual({ kind: 'none' });
  });

  it('throws a DomainError when a function fails', async () => {
    const db = { rpc: vi.fn(() => Promise.resolve({ data: null, error: { message: 'boom' } })) } as unknown as SupabaseClient;
    await expect(new ReportService(db).dashboard('agency', { period: 'month' }, '2026-11-23')).rejects.toThrow(/boom/);
  });
});

describe('ReportService health and workload', () => {
  it('maps the health row, with null unowned counts for a broker, and passes the agency day', async () => {
    const calls: unknown[] = [];
    const rpc = vi.fn((fn: string, args: unknown) => {
      calls.push([fn, args]);
      return Promise.resolve({ data: [{ on_market_60: 3, unowned_properties: null, unowned_contacts: null }], error: null });
    });
    const health = await new ReportService({ rpc } as unknown as SupabaseClient).portfolioHealth('2026-11-23');
    expect(health).toEqual({ onMarket60: 3, unownedProperties: null, unownedContacts: null });
    expect(calls).toEqual([['report_portfolio_health', { p_today: '2026-11-23' }]]);
  });

  it('maps the workload rows', async () => {
    const rpc = vi.fn(() =>
      Promise.resolve({ data: [{ member_id: 'm1', display_name: 'Ана', due_today: 2, overdue: 1, no_next_action: 4 }], error: null }),
    );
    expect(await new ReportService({ rpc } as unknown as SupabaseClient).workloadToday()).toEqual([
      { memberId: 'm1', name: 'Ана', dueToday: 2, overdue: 1, noNextAction: 4 },
    ]);
  });
});

describe('ReportService.brokerTable', () => {
  const row = (over: Record<string, unknown>) => ({
    member_id: 'm1', is_total: false, display_name: 'Ана', won_count: 1, won_value: 100, won_without_value: 0,
    lost_count: 0, new_deals: 2, calls: 3, viewings_done: 4, median_speed_seconds: 60, win_rate: 1, ...over,
  });
  const table = (isCurrent: boolean) => [
    row({ member_id: null, is_total: true, display_name: null, won_count: isCurrent ? 5 : 2 }),
    row({ member_id: 'm1', display_name: 'Ана', won_count: isCurrent ? 1 : 1 }),
    row({ member_id: 'm2', display_name: 'Борис', won_count: isCurrent ? 4 : 1, median_speed_seconds: null, win_rate: null }),
  ];
  function db() {
    const calls: Args[] = [];
    const rpc = vi.fn((_fn: string, args: Args) => {
      calls.push(args);
      return Promise.resolve({ data: table(args.p_from === '2026-11-01'), error: null });
    });
    return { client: { rpc } as unknown as SupabaseClient, calls };
  }

  it('returns the total and the members sorted by Спечелени, without a comparison, for an owner', async () => {
    const { client, calls } = db();
    const out = await new ReportService(client).brokerTable('month', { sort: 'won', dir: 'desc' }, '2026-11-23', null);

    expect(calls).toEqual([{ p_from: '2026-11-01', p_to: '2026-11-23' }]);
    expect(out.data.total).toMatchObject({ isTotal: true, wonCount: 5, memberId: null });
    expect(out.data.rows.map((r) => r.name)).toEqual(['Борис', 'Ана']);
    expect(out.data.previous).toBeNull();
    expect(out.data.rows[0]).toMatchObject({ medianSpeedSeconds: null, winRate: null });
  });

  it("for a broker keeps their own row and fetches the previous period's figures", async () => {
    const { client, calls } = db();
    const out = await new ReportService(client).brokerTable('month', { sort: 'won', dir: 'desc' }, '2026-11-23', 'm1');

    expect(calls).toHaveLength(2);
    expect(calls).toContainEqual({ p_from: '2026-10-01', p_to: '2026-10-23' });
    expect(out.data.rows.map((r) => r.memberId)).toEqual(['m1']);
    expect(out.data.previous?.total?.wonCount).toBe(2);
    expect(out.data.previous?.byMember.m1.wonCount).toBe(1);
  });
});
