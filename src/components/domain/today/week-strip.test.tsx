import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { WeekStrip } from './week-strip';

let search = '';
vi.mock('next/navigation', () => ({
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(search),
}));

const DAYS = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'];
const week = (counts: number[], selected = DAYS[0], prev: string | null = null) => ({
  today: '2026-11-23',
  selected,
  days: DAYS.map((date, i) => ({ date, count: counts[i] })),
  prev,
  next: '2026-11-30',
});

function render(props: Parameters<typeof WeekStrip>[0], locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="UTC">
      <WeekStrip {...props} />
    </NextIntlClientProvider>,
  );
}

/** The `href` of the link labelled `label`, or undefined. */
const hrefOf = (html: string, label: string) =>
  html.match(new RegExp(`<a[^>]*aria-label="${label}"[^>]*>`))?.[0].match(/href="([^"]*)"/)?.[1];

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('WeekStrip (spec work-views rule 9, AC-3)', () => {
  it('shows seven days with weekday and date, today named and selected', () => {
    const html = render({ week: week([1, 2, 0, 0, 0, 0, 0]) });
    expect(text(html)).toMatch(/^Today 23 Tue 24 Wed 25 Thu 26 Fri 27 Sat 28 Sun 29$/);
    expect(html.match(/aria-current="date"/g)).toHaveLength(1);
    expect(html.match(/<a[^>]*aria-current="date"[^>]*>/)?.[0]).toContain('aria-label="Monday, November 23 · 1 task"');
    expect(text(render({ week: week([0, 0, 0, 0, 0, 0, 0]) }, 'bg'))).toMatch(/^Днес 23 вт 24/i);
  });

  it('draws up to three dots, then the number', () => {
    const html = render({ week: week([3, 0, 0, 5, 0, 0, 0]) });
    expect(html.match(/data-dot/g)).toHaveLength(3);
    expect(text(html)).toContain('Thu 26 5');
    expect(html).toContain('aria-label="Thursday, November 26 · 5 tasks"');
    expect(html).toContain('aria-label="Wednesday, November 25 · no tasks"');
  });

  it('links each day to ?day=, today without it, keeping the other params', () => {
    search = 'scope=agency&type=call';
    const html = render({ week: week([0, 0, 0, 0, 0, 0, 0], '2026-11-26') });
    expect(html).toContain('href="/today?scope=agency&amp;type=call&amp;day=2026-11-26"');
    expect(html).toContain('href="/today?scope=agency&amp;type=call"');
    search = '';
  });

  it('has no back arrow in the current week; the forward arrow moves seven days', () => {
    const html = render({ week: week([0, 0, 0, 0, 0, 0, 0]) });
    expect(html).not.toContain('aria-label="Previous 7 days"');
    expect(hrefOf(html, 'Next 7 days')).toBe('/today?day=2026-11-30');
  });

  it('goes back a week from a later one, to today without ?day=', () => {
    const later = { ...week([0, 0, 0, 0, 0, 0, 0]), today: '2026-11-16', selected: '2026-11-23', prev: '2026-11-16' };
    expect(hrefOf(render({ week: later }), 'Previous 7 days')).toBe('/today');
  });
});
