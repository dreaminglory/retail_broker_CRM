import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import type { Inquiry } from '@/domain/inquiries/types';
import type { Task } from '@/domain/tasks/types';
import { MostImportantCard } from './most-important-card';

const NOW = new Date('2026-11-23T10:00:00Z'); // 12:00 in Sofia

function render(props: Parameters<typeof MostImportantCard>[0], locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="UTC" now={NOW}>
      <MostImportantCard {...props} />
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const task = (overrides: Partial<Task>) =>
  ({
    id: 'task-1',
    title: 'Call the owner about the counter-offer',
    task_type: 'call',
    status: 'pending',
    due_at: '2026-11-23T15:00:00Z',
    opportunity_id: 'deal-1',
    contact_id: 'contact-1',
    inquiry_id: null,
    opportunity_title: 'Ivan Petrov · 3-room, Lozenets',
    call_phone: { value: '+359888111222', type: 'phone', name: 'Ivan Petrov' },
    property: null,
    ...overrides,
  }) as unknown as Task;

describe('MostImportantCard (spec work-views rule 7, FR-TOD-08)', () => {
  it("shows a call task's title, context and the phone-loop links", () => {
    const html = render({ pick: { kind: 'today', item: task({}) }, timeZone: 'Europe/Sofia' });
    expect(text(html)).toContain('Most important now');
    expect(text(html)).toContain('Call the owner about the counter-offer');
    expect(text(html)).toContain('Ivan Petrov · Ivan Petrov · 3-room, Lozenets · by 05:00 PM');
    expect(html).toContain('href="tel:+359888111222"');
  });

  it('says how long an overdue task has waited', () => {
    const html = render({ pick: { kind: 'overdue', item: task({ due_at: '2026-11-22T10:00:00Z' }) }, timeZone: 'Europe/Sofia' });
    expect(text(html)).toContain('Overdue · 1 day ago');
  });

  it('opens a task that is not a call on its deal', () => {
    const html = render({ pick: { kind: 'today', item: task({ task_type: 'viewing', call_phone: null }) }, timeZone: 'Europe/Sofia' });
    expect(html).not.toContain('tel:');
    expect(html).toMatch(/<a[^>]*href="\/opportunities\/deal-1"[^>]*>Open</);
  });

  it('opens a waiting inquiry', () => {
    const inquiry = {
      id: 'inq-1',
      caller_name: 'Nikolay T.',
      caller_phone: '+359888000111',
      caller_email: null,
      subject: '2-room to rent, Mladost',
      received_at: '2026-11-23T09:35:00Z',
    } as unknown as Inquiry;
    const html = render({ pick: { kind: 'inquiry', item: inquiry }, timeZone: 'Europe/Sofia' }, 'bg');
    expect(text(html)).toContain('Поемете запитването от Nikolay T.');
    expect(text(html)).toContain('2-room to rent, Mladost · получено преди 25 минути');
    expect(html).toContain('href="/inquiries?id=inq-1"');
  });
});
