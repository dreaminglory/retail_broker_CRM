import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from '@/components/ui/dialog';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';

vi.mock('@/app/(dashboard)/exceptions/actions', () => ({
  snoozeExceptionAction: vi.fn(),
  endSnoozeAction: vi.fn(),
}));

const { SnoozeForm, SnoozedList } = await import('./snooze-dialog');

const DEAL = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-11-29T10:00:00Z';

function render(ui: React.ReactNode, locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia" now={new Date(NOW)}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('SnoozeForm: "Отложи до" (spec rule 17)', () => {
  const form = (locale: 'en' | 'bg') =>
    render(
      <Dialog open>
        <SnoozeForm opportunityId={DEAL} ruleKey="deal_stale" title="Office, Centre" today="2026-11-29" onDone={() => {}} />
      </Dialog>,
      locale,
    );

  it('offers tomorrow, in 3 days, next Monday and a date, tomorrow selected, and an optional reason', () => {
    const html = form('en');

    expect(text(html)).toContain('Snooze until');
    expect(text(html)).toMatch(/Tomorrow.*In 3 days.*Next Monday.*Date/);
    expect(html).toMatch(/aria-checked="true"[^>]*>[^<]*Tomorrow/);
    expect(html).toMatch(/<textarea[^>]*maxLength="200"/);
    expect(html).not.toMatch(/<textarea[^>]*required/);
    expect(text(html)).toContain('Office, Centre');
  });

  it('reads in Bulgarian', () => {
    expect(text(form('bg'))).toMatch(/Отложи до.*Утре.*След 3 дни.*Следващия понеделник/);
  });
});

describe('SnoozedList: "Отложени (N)" at the foot of a section', () => {
  const items = [
    {
      id: 's1',
      opportunityId: DEAL,
      ruleKey: 'deal_stale' as const,
      snoozedBy: 'u1',
      snoozedByName: 'Мария',
      snoozedUntil: '2026-12-01T22:00:00Z',
      reason: 'Чака банката',
      createdAt: '2026-11-28T09:00:00Z',
      title: 'Office, Centre',
    },
  ];

  it('is collapsed with its count; each row shows the deal, who, until when, why and "Return now"', () => {
    const html = render(<SnoozedList items={items} />);

    expect(html).toMatch(/<details(?![^>]*open)/);
    expect(text(html)).toContain('Snoozed (1)');
    expect(text(html)).toContain('Office, Centre');
    expect(text(html)).toMatch(/Мария · until .*Dec 2/);
    expect(text(html)).toContain('Чака банката');
    expect(text(html)).toContain('Return now');
    expect(html).toContain(`href="/opportunities/${DEAL}"`);
  });

  it('renders nothing when nothing is snoozed', () => {
    expect(render(<SnoozedList items={[]} />)).toBe('');
  });
});
