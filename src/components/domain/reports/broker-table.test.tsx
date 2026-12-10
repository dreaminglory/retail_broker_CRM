import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import type { BrokerRow, BrokerTableData } from '@/domain/reports/broker-table';
import { BrokerTable } from './broker-table';

const row = (over: Partial<BrokerRow>): BrokerRow => ({
  memberId: 'm1', isTotal: false, name: 'Мария Колева', wonCount: 3, wonValue: 250000, wonWithoutValue: 1, lostCount: 1,
  newDeals: 8, calls: 41, viewingsDone: 6, medianSpeedSeconds: 720, winRate: 0.75, ...over,
});
const total = row({ memberId: null, isTotal: true, name: null, wonCount: 5 });
const span = { from: '2026-11-01', to: '2026-11-23' };
const comparison = { from: '2026-10-01', to: '2026-10-23' };

function render(data: BrokerTableData, ownMemberId: string | null, locale: 'bg' | 'en' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia">
      <BrokerTable data={data} period="month" span={span} comparison={comparison} ownMemberId={ownMemberId} />
    </NextIntlClientProvider>,
  );
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('BrokerTable', () => {
  const data: BrokerTableData = {
    total,
    rows: [row({}), row({ memberId: 'm2', name: 'Борис', wonCount: 2, medianSpeedSeconds: null, winRate: null })],
    previous: null,
    sort: { sort: 'won', dir: 'desc' },
  };

  it('puts the total first, shows no rank or podium, and marks the sorted column', () => {
    const html = render(data, null);
    const body = html.slice(html.indexOf('<tbody'));
    expect(body.indexOf(en.Reports.total)).toBeLessThan(body.indexOf('Мария Колева'));
    expect(html).toContain('aria-sort="descending"');
    expect(html).not.toMatch(/Top 3|Podium|Rank/i);
    expect(html).not.toContain('>#<');
    expect(text(html)).toContain('€250,000');
    expect(text(html)).toContain('12 min');
    expect(text(html)).toContain('75%');
    expect(html).toContain('href="/reports?sort=won&amp;dir=asc"');
    expect(html).toContain('href="/reports?sort=speed&amp;dir=asc"');
    expect(html).toContain('href="/reports?sort=calls&amp;dir=desc"');
  });

  it('shows a dash for a missing speed or win rate, and no comparison for a manager', () => {
    const t = text(render(data, null));
    expect(t).toContain('—');
    expect(t).not.toContain('Before:');
  });

  it("shows the previous period beneath a broker's figures", () => {
    const html = render({ ...data, rows: [row({})], previous: { total: row({ isTotal: true, memberId: null, wonCount: 2 }), byMember: { m1: row({ wonCount: 1 }) } } }, 'm1', 'bg');
    expect(text(html)).toContain('Преди: октомври');
  });
});
