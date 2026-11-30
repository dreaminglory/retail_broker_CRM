import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { MandateChips } from './mandate-chip';

function render(ui: React.ReactNode, locale: 'en' | 'bg' = 'bg') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia">
      {ui}
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, '|').split('|').filter(Boolean);

const exclusive = { id: 'm1', kind: 'exclusive' as const, expires_on: '2027-02-20', offer_type: 'sale' as const };
const open = { id: 'm2', kind: 'non_exclusive' as const, expires_on: null, offer_type: 'rent' as const };

describe('MandateChips (FR-MAN-04, property-detail.png)', () => {
  it('reads "ексклузивен до 20 февруари" and "неексклузивен" in Bulgarian', () => {
    expect(text(render(<MandateChips mandates={[exclusive]} />))).toEqual(['ексклузивен до 20 февруари']);
    expect(text(render(<MandateChips mandates={[{ ...open, offer_type: 'sale' }]} />))).toEqual(['неексклузивен']);
  });

  it('names the listing when sale and rent both have a contract', () => {
    expect(text(render(<MandateChips mandates={[exclusive, open]} />))).toEqual(['Продажба: ексклузивен до 20 февруари', 'Наем: неексклузивен']);
  });

  it('reads in English', () => {
    expect(text(render(<MandateChips mandates={[exclusive]} />, 'en'))).toEqual(['exclusive until February 20']);
  });

  it('shows nothing without an open contract', () => {
    expect(render(<MandateChips mandates={[]} />)).toBe('');
  });
});
