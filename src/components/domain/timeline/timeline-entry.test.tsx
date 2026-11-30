import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import type { TimelineEntry } from '@/domain/timeline/types';
import { TimelineEntryItem } from './timeline-entry';

/**
 * Hydration: the server renders at its `now`, the browser hydrates a moment later with the
 * same props and the same provider `now`. Both must produce the same text.
 */
const SERVER_NOW = new Date('2026-11-04T10:00:08Z');

const entry: TimelineEntry = {
  type: 'task',
  timestamp: '2026-11-04T10:00:00Z',
  isCompletionEvent: false,
  data: { title: 'Call back', created_at: '2026-11-04T10:00:00Z', status: 'pending' } as never,
};

function renderAt(clock: Date) {
  vi.setSystemTime(clock);
  return renderToString(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Sofia" now={SERVER_NOW}>
      <TimelineEntryItem entry={entry} />
    </NextIntlClientProvider>
  );
}

describe('TimelineEntryItem property link rows', () => {
  const link: TimelineEntry = {
    type: 'audit',
    timestamp: '2026-11-04T09:00:00Z',
    data: {
      id: 'a1',
      agency_id: 'agency-1',
      entity_type: 'opportunity',
      entity_id: 'opp-1',
      action: 'status_change',
      field_name: 'property_link',
      old_value: 'candidate',
      new_value: 'offered',
      metadata: { property_id: 'p-1', property_code: 1001 },
      performed_by: null,
      performed_at: '2026-11-04T09:00:00Z',
      opportunity: { id: 'opp-1', title: 'Ivan buys' },
    },
  };

  const render = (showDeal?: boolean) =>
    renderToString(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Sofia" now={SERVER_NOW}>
        <TimelineEntryItem entry={link} showDeal={showDeal} />
      </NextIntlClientProvider>
    );

  it('names the property once on the deal timeline, as a link', () => {
    const html = render();

    expect(html.match(/#1001/g)).toHaveLength(1);
    expect(html).toContain('href="/properties/p-1"');
  });

  it('names the deal, not its own code, on the property timeline', () => {
    const html = render(true);

    expect(html).not.toContain('#1001');
    expect(html).toContain('Ivan buys');
  });
});

describe('TimelineEntryItem relative time', () => {
  afterEach(() => vi.useRealTimers());

  it('renders the same on the server and at hydration a second later', () => {
    vi.useFakeTimers();
    const server = renderAt(SERVER_NOW);
    const client = renderAt(new Date(SERVER_NOW.getTime() + 1000));

    expect(server).toContain('8 seconds ago');
    expect(client).toBe(server);
  });
});

describe('TimelineEntryItem requirement rows (AD-059)', () => {
  const lozenets = { settlement_id: 's-1', settlement_bg: 'София', settlement_en: 'Sofia', area_id: 'a-1', area: 'Лозенец' };
  const mladost = { settlement_id: 's-1', settlement_bg: 'София', settlement_en: 'Sofia', area_id: 'a-2', area: 'Младост 1' };
  const varna = { settlement_id: 's-2', settlement_bg: 'Варна', settlement_en: 'Varna', area_id: null, area: null };

  const audit = (metadata: Record<string, unknown>): TimelineEntry => ({
    type: 'audit',
    timestamp: '2026-11-04T09:00:00Z',
    data: {
      id: 'a1',
      agency_id: 'agency-1',
      entity_type: 'opportunity',
      entity_id: 'opp-1',
      action: 'field_change',
      field_name: 'requirement',
      old_value: null,
      new_value: null,
      metadata,
      performed_by: null,
      performed_at: '2026-11-04T09:00:00Z',
    },
  });

  const render = (locale: 'bg' | 'en', entry: TimelineEntry) =>
    renderToString(
      <NextIntlClientProvider locale={locale} messages={locale === 'bg' ? bg : en} timeZone="Europe/Sofia" now={SERVER_NOW}>
        <TimelineEntryItem entry={entry} />
      </NextIntlClientProvider>
    )
      .replace(/<!-- -->/g, '')
      .replace(/[\u00a0\u202f]/g, ' ');

  const ac2 = audit({
    event: 'changed',
    changes: [
      { field: 'budget_max', from: 200000, to: 220000 },
      { field: 'locations', from: [lozenets], to: [lozenets, mladost] },
    ],
  });

  it('shows AC-2 as one entry with the old and new budget and locations (BG)', () => {
    const html = render('bg', ac2);

    expect(html).toContain('Изискванията са променени');
    expect(html).toContain('Бюджет до');
    expect(html).toContain('200 000 €');
    expect(html).toContain('220 000 €');
    expect(html).toContain('Местоположение');
    expect(html).toContain('Младост 1');
  });

  it('shows AC-2 in English', () => {
    const html = render('en', ac2);

    expect(html).toContain('Requirements changed');
    expect(html).toContain('Budget up to');
    expect(html).toContain('€200,000');
    expect(html).toContain('€220,000');
    expect(html).toContain('Locations');
  });

  it.each([
    ['bg', 'Варна', 'Апартамент', 'Задължителни', 'бюджет'],
    ['en', 'Varna', 'Apartment', 'Must-haves', 'budget'],
  ] as const)('shows a created entry with the settlement in the locale and the must-haves together (%s)', (locale, settlement, type, must, budget) => {
    const html = render(
      locale,
      audit({
        event: 'created',
        changes: [
          { field: 'budget_max', from: null, to: 800 },
          { field: 'property_types', from: [], to: ['apartment'] },
          { field: 'budget_must', from: false, to: true },
          { field: 'locations', from: [], to: [varna] },
        ],
      })
    );

    expect(html).toContain(settlement);
    expect(html).toContain(type);
    expect(html).toContain(must);
    expect(html).toContain(budget);
  });

  it.each([
    ['bg', 'Изискванията са премахнати', 'Стаи от'],
    ['en', 'Requirements removed', 'Rooms from'],
  ] as const)('shows a removed entry with what it had (%s)', (locale, title, label) => {
    const html = render(locale, audit({ event: 'removed', changes: [{ field: 'rooms_min', from: 2, to: null }] }));

    expect(html).toContain(title);
    expect(html).toContain(label);
  });

  it('writes the type list as the summary does', () => {
    const html = render('bg', audit({ event: 'created', changes: [{ field: 'property_types', from: [], to: ['apartment', 'maisonette'] }] }));

    expect(html).toContain('Апартамент или мезонет');
  });

  it('keeps the area name the entry was saved with', () => {
    const renamed = { ...lozenets, area: 'Лозенец (стар)' };

    expect(render('en', audit({ event: 'created', changes: [{ field: 'locations', from: [], to: [renamed] }] }))).toContain('Лозенец (стар)');
  });

  it('names a changed must-have and its two states', () => {
    const html = render('en', audit({ event: 'changed', changes: [{ field: 'rooms_must', from: false, to: true }] }));

    expect(html).toContain('Rooms: must-have');
    expect(html).toContain('No');
    expect(html).toContain('Yes');
  });
});

describe('TimelineEntryItem call channel (spec phone-loop rule 10)', () => {
  const call = (channel: string | null): TimelineEntry => ({
    type: 'task',
    timestamp: '2026-11-04T10:00:00Z',
    isCompletionEvent: true,
    data: { title: 'Call with Ivan', task_type: 'call', channel, outcome: 'Wants a viewing', created_at: '2026-11-04T09:00:00Z', completed_at: '2026-11-04T10:00:00Z', status: 'completed' } as never,
  });
  const show = (locale: 'en' | 'bg', e: TimelineEntry) =>
    renderToString(
      <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia" now={SERVER_NOW}>
        <TimelineEntryItem entry={e} />
      </NextIntlClientProvider>,
    );

  it.each([
    ['en', 'viber', 'Viber'],
    ['en', 'phone', 'Phone'],
    ['bg', 'phone', 'Телефон'],
    ['bg', 'email', 'Имейл'],
  ] as const)('labels a logged call with its channel (%s, %s)', (locale, channel, label) => {
    expect(show(locale, call(channel))).toMatch(new RegExp(`data-testid="call-channel"[^>]*>(<[^>]+>)*${label}<`));
  });

  it('shows no channel on an ordinary task', () => {
    expect(show('en', call(null))).not.toContain('data-testid="call-channel"');
  });

  it("shows the channel on the call's completion only, not on its creation", () => {
    expect(show('en', { ...call('phone'), isCompletionEvent: false } as TimelineEntry)).not.toContain('data-testid="call-channel"');
  });
});

describe('TimelineEntryItem contact history (data-history)', () => {
  const details = (performer: string | null, changes: unknown[]): TimelineEntry => ({
    type: 'audit',
    timestamp: '2026-11-04T09:00:00Z',
    data: {
      id: 'a2',
      agency_id: 'agency-1',
      entity_type: 'contact',
      entity_id: 'c-1',
      action: 'field_change',
      field_name: 'details',
      old_value: null,
      new_value: null,
      metadata: { changes },
      performed_by: performer,
      performed_at: '2026-11-04T09:00:00Z',
      ...(performer ? { author: { display_name: 'Bob Manager', email: 'bob@alpha.bg' } } : {}),
    } as never,
  });

  const show = (locale: 'bg' | 'en', item: TimelineEntry) =>
    renderToString(
      <NextIntlClientProvider locale={locale} messages={locale === 'bg' ? bg : en} timeZone="Europe/Sofia" now={SERVER_NOW}>
        <TimelineEntryItem entry={item} />
      </NextIntlClientProvider>
    );

  const nameAndCompany = [
    { field: 'last_name', from: 'Ivanov', to: 'Petrov' },
    { field: 'company_name', from: null, to: 'Petrov OOD' },
  ];

  it.each([
    ['en', 'Contact details changed', 'Last name', 'Company'],
    ['bg', 'Данните на контакта са променени', 'Фамилия', 'Фирма'],
  ] as const)('lists each change with old and new value in %s (AC-1)', (locale, title, lastName, company) => {
    const html = show(locale, details('u-1', nameAndCompany));

    expect(html).toContain(title);
    expect(html).toContain(lastName);
    expect(html).toContain(company);
    expect(html).toContain('Ivanov');
    expect(html).toContain('Petrov OOD');
    expect(html).toContain('Bob Manager');
  });

  it.each([
    ['en', 'Notes edited'],
    ['bg', 'Бележките са редактирани'],
  ] as const)('shows a notes edit without text in %s', (locale, label) => {
    expect(show(locale, details('u-1', [{ field: 'notes', changed: true }]))).toContain(label);
  });

  it.each([
    ['en', 'System'],
    ['bg', 'Система'],
  ] as const)('names "%s" performer as System when there is no user', (locale, label) => {
    expect(show(locale, details(null, nameAndCompany))).toContain(`>${label}<`);
  });
});

describe('TimelineEntryItem contact method history (data-history)', () => {
  const method = (metadata: Record<string, unknown>): TimelineEntry => ({
    type: 'audit',
    timestamp: '2026-11-04T09:00:00Z',
    data: {
      id: 'a3',
      agency_id: 'agency-1',
      entity_type: 'contact',
      entity_id: 'c-1',
      action: 'field_change',
      field_name: 'contact_method',
      old_value: null,
      new_value: null,
      metadata,
      performed_by: 'u-1',
      performed_at: '2026-11-04T09:00:00Z',
      author: { display_name: 'Bob Manager', email: 'bob@alpha.bg' },
    } as never,
  });

  const show = (locale: 'bg' | 'en', item: TimelineEntry) =>
    renderToString(
      <NextIntlClientProvider locale={locale} messages={locale === 'bg' ? bg : en} timeZone="Europe/Sofia" now={SERVER_NOW}>
        <TimelineEntryItem entry={item} />
      </NextIntlClientProvider>
    );

  it.each([
    ['en', 'Contact method added', 'Phone'],
    ['bg', 'Добавен метод за връзка', 'Телефон'],
  ] as const)('shows an added phone grouped, with its label, in %s (AC-2)', (locale, title, type) => {
    const html = show(locale, method({ event: 'added', type: 'phone', value: '+359888123456', label: 'Work' }));

    expect(html).toContain(title);
    expect(html).toContain(type);
    expect(html).toContain('+359 88 812 3456');
    expect(html).toContain('Work');
  });

  it.each([
    ['en', 'Contact method removed'],
    ['bg', 'Премахнат метод за връзка'],
  ] as const)('keeps a removed email readable in %s', (locale, title) => {
    const html = show(locale, method({ event: 'removed', type: 'email', value: 'ivan@abv.bg', label: null }));

    expect(html).toContain(title);
    expect(html).toContain('ivan@abv.bg');
  });

  it.each([
    ['en', 'Primary contact method set'],
    ['bg', 'Зададен основен метод за връзка'],
  ] as const)('names the new primary in %s', (locale, title) => {
    const html = show(locale, method({ event: 'primary', type: 'viber', value: '+359888123456', label: null }));

    expect(html).toContain(title);
    expect(html).toContain('Viber');
  });
});

describe('TimelineEntryItem viewing rows (property-deals, AC-3)', () => {
  const done: TimelineEntry = {
    type: 'audit',
    timestamp: '2026-11-04T09:00:00Z',
    data: {
      id: 'a-v1',
      agency_id: 'agency-1',
      entity_type: 'viewing',
      entity_id: 'v-1',
      action: 'status_change',
      field_name: 'status',
      old_value: 'scheduled',
      new_value: 'done',
      metadata: { opportunity_id: 'opp-1', property_id: 'p-1', property_code: 1042, interest: 'high', feedback: 'Харесва му, иска паркомясто' },
      performed_by: null,
      performed_at: '2026-11-04T09:00:00Z',
      opportunity: { id: 'opp-1', title: 'Ivan buys' },
    },
  };

  const render = (messages: typeof en, locale: string, showDeal?: boolean) =>
    renderToString(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Sofia" now={SERVER_NOW}>
        <TimelineEntryItem entry={done} showDeal={showDeal} />
      </NextIntlClientProvider>
    );

  it('quotes the feedback once with the interest, naming the property on the deal', () => {
    const html = render(en, 'en');
    expect(html).toContain('Viewing #1042');
    expect(html.match(/Харесва му, иска паркомясто/g)).toHaveLength(1);
    expect(html).toContain('Interest: High');
    expect(html).toContain('href="/properties/p-1"');
  });

  it('names the deal on the property timeline, in Bulgarian', () => {
    const html = render(bg as typeof en, 'bg', true);
    expect(html).toContain('Оглед #1042');
    expect(html).toContain('Интерес: Силен');
    expect(html).toContain('href="/opportunities/opp-1"');
  });
});
