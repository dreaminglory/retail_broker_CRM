import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { exceptionsHref, FilterChips } from './filter-chips';
import { KpiTiles } from './kpi-tiles';
import type { ExceptionTiles } from '@/domain/exceptions/view';

const NOW = '2026-11-29T10:00:00Z';

function render(ui: React.ReactNode, locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia" now={new Date(NOW)}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('exceptionsHref: the page\'s filters in the URL', () => {
  it('keeps the other filters and drops the defaults', () => {
    expect(exceptionsHref({ kind: 'all', mine: false })).toBe('/exceptions');
    expect(exceptionsHref({ kind: 'deal', mine: true })).toBe('/exceptions?kind=deal&mine=1');
    expect(exceptionsHref({ kind: 'all', mine: true })).toBe('/exceptions?mine=1');
  });
});

describe('FilterChips (spec rules 14, 15)', () => {
  const chips = { all: 5, deal: 3, inquiry: 0, task: 2, property: 0 };

  it('shows Всички and the non-zero chips with counts; a zero chip is hidden', () => {
    const html = render(<FilterChips chips={chips} kind="all" mine={false} />);

    expect(text(html)).toMatch(/All 5 .*Deals 3 .*Tasks 2/);
    expect(text(html)).not.toContain('Inquiries');
    expect(text(html)).not.toContain('Properties');
    expect(html).toContain('href="/exceptions?kind=deal"');
  });

  it('marks the active chip and keeps a selected chip with 0 visible', () => {
    const html = render(<FilterChips chips={chips} kind="inquiry" mine={false} />);

    expect(text(html)).toContain('Inquiries 0');
    expect(html).toMatch(/aria-current="page"[^>]*href="\/exceptions\?kind=inquiry"|href="\/exceptions\?kind=inquiry"[^>]*aria-current="page"/);
  });

  it('"Само моите" is a link that toggles ?mine=1 and keeps the chip', () => {
    expect(render(<FilterChips chips={chips} kind="deal" mine={false} />)).toContain('href="/exceptions?kind=deal&amp;mine=1"');
    const on = render(<FilterChips chips={chips} kind="deal" mine />);
    expect(on).toContain('href="/exceptions?kind=deal"');
    expect(on).toContain('aria-checked="true"');
  });

  it('reads in Bulgarian', () => {
    expect(text(render(<FilterChips chips={chips} kind="all" mine={false} />, 'bg'))).toMatch(/Всички 5 .*Сделки 3 .*Задачи 2 .*Само моите/);
  });
});

describe('KpiTiles (spec rule 13)', () => {
  const tiles: ExceptionTiles = {
    critical: 2,
    open: 16,
    openRules: 5,
    snoozed: 1,
    snoozedLatest: '2026-12-04T22:00:00Z',
    oldest: { kind: 'deal', label: 'Тодор М.', days: 12 },
  };

  it('shows the four figures with their lines', () => {
    const t = text(render(<KpiTiles tiles={tiles} />, 'bg'));

    expect(t).toMatch(/Критични 2 /);
    expect(t).toMatch(/Отворени 16 по 5 правила/);
    expect(t).toMatch(/Отложени 1 до най-късно 5 декември/);
    expect(t).toMatch(/Най-старо 12 дни Тодор М\./);
  });

  it('marks Критични above 0 and shows "—" with nothing open', () => {
    expect(render(<KpiTiles tiles={tiles} />)).toContain('data-alert="true"');
    const empty = render(<KpiTiles tiles={{ critical: 0, open: 0, openRules: 0, snoozed: 0, snoozedLatest: null, oldest: null }} />);
    expect(empty).not.toContain('data-alert');
    expect(text(empty)).toMatch(/Oldest — /);
  });
});

describe('"Само моите" works from the keyboard like a checkbox (review fix)', () => {
  const event = (key: string) => {
    const calls: string[] = [];
    return { calls, e: { key, preventDefault: () => calls.push('prevent'), currentTarget: { click: () => calls.push('click') } } };
  };

  it('Space toggles it instead of scrolling the page', async () => {
    const { toggleOnSpace } = await import('./filter-chips');
    const space = event(' ');
    toggleOnSpace(space.e);
    expect(space.calls).toEqual(['prevent', 'click']);
  });

  it('leaves other keys alone (Enter follows the link itself)', async () => {
    const { toggleOnSpace } = await import('./filter-chips');
    const enter = event('Enter');
    toggleOnSpace(enter.e);
    expect(enter.calls).toEqual([]);
  });
});
