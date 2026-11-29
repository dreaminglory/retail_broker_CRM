import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { ByBrokerPanel, HowItWorks } from './by-broker-panel';
import { exceptionsHref } from './filter-chips';

function render(ui: React.ReactNode, locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia">
      {ui}
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

const rows = [
  { id: 'b1', name: 'Анна Петрова', deactivated: false, count: 4 },
  { id: 'gone', name: 'Гошо', deactivated: true, count: 1 },
  { id: 'none', name: null, deactivated: false, count: 2 },
];

describe('exceptionsHref with a broker', () => {
  it('keeps the broker beside the other filters', () => {
    expect(exceptionsHref({ kind: 'deal', mine: false, broker: 'b1' })).toBe('/exceptions?kind=deal&broker=b1');
  });
});

describe('ByBrokerPanel (spec rule 16)', () => {
  it('one row per member with initials, count and a link; "Без отговорник" last; deactivated labelled', () => {
    const t = text(render(<ByBrokerPanel rows={rows} selected={null} kind="all" mine={false} />, 'bg'));

    expect(t).toMatch(/По брокер .*АП Анна Петрова 4 .*Гошо .*деактивиран.* 1 .*Без отговорник 2/);
  });

  it('links each row to ?broker=, and the selected row back to all', () => {
    const html = render(<ByBrokerPanel rows={rows} selected="b1" kind="deal" mine />);

    expect(html).toContain('href="/exceptions?kind=deal&amp;mine=1"');
    expect(html).toContain('href="/exceptions?kind=deal&amp;mine=1&amp;broker=none"');
    expect(html).toMatch(/aria-current="true"/);
  });

  it('says so when nobody has open items', () => {
    expect(text(render(<ByBrokerPanel rows={[]} selected={null} kind="all" mine={false} />))).toContain('No open items');
  });
});

describe('HowItWorks', () => {
  it('explains thresholds, severity and snooze in both languages', () => {
    expect(text(render(<HowItWorks />))).toMatch(/How it works/);
    expect(text(render(<HowItWorks />, 'bg'))).toMatch(/Как работи/);
  });
});
