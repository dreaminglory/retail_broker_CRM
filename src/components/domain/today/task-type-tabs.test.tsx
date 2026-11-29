import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { TaskTypeTabs } from './task-type-tabs';

let search = 'scope=agency';
vi.mock('next/navigation', () => ({
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(search),
}));

function render(props: Parameters<typeof TaskTypeTabs>[0], locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="UTC">
      <TaskTypeTabs {...props} />
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('TaskTypeTabs (spec work-views rule 10, AC-4)', () => {
  const counts = { all: 3, call: 2, viewing: 1, follow_up: 0 };

  it('shows each tab with its count, in Bulgarian and English', () => {
    expect(text(render({ active: 'all', counts }, 'bg'))).toBe('Всички 3 Обаждания 2 Огледи 1 Последващи 0');
    expect(text(render({ active: 'all', counts }))).toBe('All 3 Calls 2 Viewings 1 Follow-ups 0');
  });

  it('links each tab to its ?type=, keeping the other params; Всички drops ?type=', () => {
    search = 'scope=agency&type=call';
    const html = render({ active: 'call', counts });
    expect(html).toContain('href="/today?scope=agency&amp;type=viewing"');
    expect(html).toContain('href="/today?scope=agency"');
    expect(html).toMatch(/aria-current="page"[^>]*><span[^>]*>Calls</);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it('shows a 0 tab disabled, not as a link', () => {
    search = '';
    const html = render({ active: 'all', counts });
    expect(html).not.toContain('type=follow_up');
    expect(html).toMatch(/aria-disabled="true"[^>]*><span[^>]*>Follow-ups</);
  });
});
