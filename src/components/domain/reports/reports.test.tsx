import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { buildFunnel, buildSources } from '@/domain/reports/funnel';
import type { DashboardData } from '@/domain/reports/types';
import { durationParts } from './duration';
import { KpiTile } from './kpi-tile';
import { PeriodSwitch } from './period-switch';
import { reportHref } from './report-href';
import { ReportSection } from './report-section';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

function render(ui: React.ReactNode, locale: 'bg' | 'en' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia">
      {ui}
    </NextIntlClientProvider>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('reportHref', () => {
  it('leaves the defaults (month, everyone) out of the URL', () => {
    expect(reportHref('/dashboard', 'month')).toBe('/dashboard');
    expect(reportHref('/dashboard', 'week')).toBe('/dashboard?period=week');
    expect(reportHref('/dashboard', 'month', 'b1')).toBe('/dashboard?broker=b1');
    expect(reportHref('/dashboard', 'year', 'b1')).toBe('/dashboard?period=year&broker=b1');
  });
});

describe('durationParts', () => {
  it.each([
    [30, 'seconds'],
    [12 * 60, 'minutes'],
    [3600, 'hours'],
    [2 * 3600 + 5 * 60, 'hoursMinutes'],
    [24 * 3600, 'days'],
    [27 * 3600, 'daysHours'],
  ] as const)('%d s is %s', (seconds, key) => {
    expect(durationParts(seconds).key).toBe(key);
  });

  it('rounds to the nearest minute', () => {
    expect(durationParts(89)).toEqual({ key: 'minutes', values: { count: 1 } });
    expect(durationParts(3599)).toEqual({ key: 'hours', values: { hours: 1 } });
  });
});

describe('PeriodSwitch', () => {
  it('links each period, marks the current one and keeps the broker', () => {
    const html = render(<PeriodSwitch basePath="/dashboard" period="quarter" broker="b1" />);
    expect(html).toContain('href="/dashboard?period=week&amp;broker=b1"');
    expect(html).toContain('href="/dashboard?broker=b1"'); // month = default
    expect(html).toMatch(/aria-current="page"[^>]*>Quarter</);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });
});

describe('KpiTile delta', () => {
  const tile = (delta: Parameters<typeof KpiTile>[0]['delta'], note?: string) =>
    render(<KpiTile label="Won deals" value="9" delta={delta} compareLabel="October" note={note} />);

  it('a rise in a percent shows the arrow, the size and the comparison, in the good colour', () => {
    const html = tile({ kind: 'percent', direction: 'up', value: 12, tone: 'good' });
    expect(text(html)).toContain('Up: 12% vs October');
    expect(html).toContain('text-success');
  });

  it('a fall that is bad is red; a fall that is good (speed) is not', () => {
    expect(tile({ kind: 'percent', direction: 'down', value: -6, tone: 'bad' })).toContain('text-danger');
    expect(tile({ kind: 'percent', direction: 'down', value: -6, tone: 'good' })).toContain('text-success');
  });

  it('a small count shows the plain difference, not a percent', () => {
    expect(text(tile({ kind: 'difference', direction: 'up', value: 2, tone: 'good' }))).toContain('Up: 2 vs October');
  });

  it('no comparison shows a dash; no change says so', () => {
    expect(text(tile({ kind: 'none' }))).toContain('— vs October');
    expect(text(tile({ kind: 'percent', direction: 'flat', value: 0, tone: 'neutral' }))).toContain('no change vs October');
  });

  it('shows the note under the delta', () => {
    expect(text(tile({ kind: 'none' }, '2 without a value'))).toContain('2 without a value');
  });
});

const funnelRows = [10, 8, 4, 2, 1].map((deals, i) => ({
  step: (['created', 'viewing', 'offer', 'deposit', 'won'] as const)[i],
  stepOrder: i + 1,
  deals,
}));
const none = { kind: 'none' } as const;
const data = (over: Partial<DashboardData> = {}): DashboardData => ({
  period: 'month',
  span: { from: '2026-11-01', to: '2026-11-23' },
  comparison: { from: '2026-10-01', to: '2026-10-23' },
  tiles: {
    won: { value: 5, previous: 4, delta: { kind: 'difference', direction: 'up', value: 1, tone: 'good' } },
    wonValue: { value: 250000, previous: 0, delta: none, withoutValue: 1 },
    newInquiries: { value: 40, previous: 50, delta: { kind: 'percent', direction: 'down', value: -20, tone: 'bad' } },
    viewings: { value: 20, previous: 10, delta: none },
    speed: { value: 2 * 3600 + 5 * 60, previous: null, delta: none, uncontacted: 3 },
  },
  wonByMonth: Array.from({ length: 12 }, (_, i) => ({
    month: `${i < 2 ? 2025 : 2026}-${String(((i + 11) % 12) + 1).padStart(2, '0')}-01`,
    wonCount: i === 11 ? 5 : 0,
    wonValue: i === 11 ? 250000 : 0,
    wonWithoutValue: 0,
  })),
  funnel: buildFunnel(funnelRows),
  sources: buildSources([
    { sourceId: 's1', sourceName: 'Imot.bg', inquiries: 30, becameDeal: 3 },
    { sourceId: null, sourceName: null, inquiries: 10, becameDeal: 0 },
  ]),
  ...over,
});

const extras = {
  health: { onMarket60: 4, unownedProperties: 2, unownedContacts: 0 },
  workload: [
    { memberId: 'b1', name: 'Anna Petrova', dueToday: 3, overdue: 2, noNextAction: 0 },
    { memberId: 'b2', name: 'Boris Ivanov', dueToday: 0, overdue: 0, noNextAction: 5 },
  ],
  ownMemberId: null,
};

describe('ReportSection', () => {
  const brokers = [{ id: 'b1', name: 'Anna Petrova' }];

  it('shows the subtitle with span and comparison, five tiles and the three blocks (en)', () => {
    const t = text(render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />));
    expect(t).toContain('Agency figures');
    expect(t).toContain('November 2026 · to 23 Nov · vs October');
    for (const label of ['Won deals', 'Value of won deals', 'New inquiries', 'Viewings', 'Speed to first contact']) expect(t).toContain(label);
    expect(t).toContain('1 without a value');
    expect(t).toContain('3 not contacted');
    expect(t).toContain('2 h 5 min');
    expect(t).toContain('Won by month');
    expect(t).toContain('Deal funnel');
    expect(t).toContain('From new deal to won : 10%');
    expect(t).toContain('Inquiry sources');
    expect(t).toContain('No source');
    expect(t).toContain('→ 3 deals');
  });

  it('labels each of the 12 bars with its count and the current month is the dark one', () => {
    const html = render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />);
    expect(html.match(/bg-ink"/g)).toHaveLength(1);
    expect(html.match(/<li class="flex min-w-0 flex-1/g)).toHaveLength(12);
  });

  it('is in Bulgarian in bg', () => {
    const t = text(render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />, 'bg'));
    expect(t).toContain('Спечелени по месеци');
    expect(t).toContain('Фуния на сделките');
    expect(t).toContain('Източници на запитвания');
    expect(t).toMatch(/[Нн]оември 2026 · към 23 ное · спрямо октомври/);
  });

  it('a broker (brokers = null) gets their own title and no broker select', () => {
    const html = render(<ReportSection data={data()} brokers={null} selectedBroker={null} {...extras} />);
    expect(text(html)).toContain('My figures');
    expect(html).not.toContain('role="combobox"');
  });

  it('owner and manager get the select', () => {
    expect(render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />)).toContain('role="combobox"');
  });

  it('an empty period shows zeros, a dash for speed and empty notes, never NaN', () => {
    const empty = data({
      tiles: {
        won: { value: 0, previous: 0, delta: none },
        wonValue: { value: 0, previous: 0, delta: none, withoutValue: 0 },
        newInquiries: { value: 0, previous: 0, delta: none },
        viewings: { value: 0, previous: 0, delta: none },
        speed: { value: null, previous: null, delta: none, uncontacted: 0 },
      },
      wonByMonth: data().wonByMonth.map((m) => ({ ...m, wonCount: 0, wonValue: 0 })),
      funnel: buildFunnel(funnelRows.map((r) => ({ ...r, deals: 0 }))),
      sources: buildSources([]),
    });
    const html = render(<ReportSection data={empty} brokers={brokers} selectedBroker={null} {...extras} />);
    expect(html).not.toMatch(/NaN|Infinity/);
    expect(text(html)).toContain('No new inquiries in this period.');
    expect(text(html)).toContain('No deals won in the last 12 months.');
  });

  it.each([
    ['week', { from: '2026-11-23', to: '2026-11-25' }, { from: '2026-11-16', to: '2026-11-18' }, /23 Nov – 25 Nov · to 25 Nov · vs last week/],
    ['quarter', { from: '2026-10-01', to: '2026-11-23' }, { from: '2026-07-01', to: '2026-08-23' }, /Q4 2026 · to 23 Nov · vs last quarter/],
    ['year', { from: '2026-01-01', to: '2026-11-23' }, { from: '2025-01-01', to: '2025-11-23' }, /2026 · to 23 Nov · vs last year/],
  ] as const)('subtitle for %s', (period, span, comparison, expected) => {
    expect(text(render(<ReportSection data={data({ period, span, comparison })} brokers={brokers} selectedBroker={null} {...extras} />))).toMatch(expected);
  });
});

describe('health and workload', () => {
  const brokers = [{ id: 'b1', name: 'Anna Petrova' }];

  it('links each health count to the list that shows exactly that set', () => {
    const html = render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />);
    expect(text(html)).toContain('Portfolio health');
    expect(html).toContain('href="/properties?market=60"');
    expect(html).toContain('href="/properties?broker=none"');
    expect(html).toContain('href="/contacts?broker=none"');
  });

  it("a broker's health has their own 60+ link and no unowned row", () => {
    const html = render(
      <ReportSection data={data()} brokers={null} selectedBroker={null} {...extras} health={{ onMarket60: 1, unownedProperties: null, unownedContacts: null }} workload={[extras.workload[0]]} ownMemberId="b1" />,
    );
    expect(html).toContain('href="/properties?market=60&amp;broker=b1"');
    expect(html).not.toContain('broker=none');
    expect(text(html)).not.toContain('No responsible broker');
    expect(html).toContain('href="/today"');
    expect(text(html)).not.toContain('Boris');
  });

  it("an owner's workload rows open Today's agency scope for that member", () => {
    const html = render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />);
    expect(html).toContain('href="/today?scope=agency&amp;broker=b1"');
    expect(html).toContain('href="/today?scope=agency&amp;broker=b2"');
    expect(text(html)).toContain('Boris Ivanov');
  });

  it('is in Bulgarian in bg', () => {
    const t = text(render(<ReportSection data={data()} brokers={brokers} selectedBroker={null} {...extras} />, 'bg'));
    expect(t).toContain('Здраве на портфолиото');
    expect(t).toContain('Натовареност днес');
  });
});

describe('Dashboard.report messages', () => {
  const keys = (o: Record<string, unknown>, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]));
  it('has the same keys in bg and en', () => {
    expect(keys(bg.Dashboard.report).sort()).toEqual(keys(en.Dashboard.report).sort());
  });
});
