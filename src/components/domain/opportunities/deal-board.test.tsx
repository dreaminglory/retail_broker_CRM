import { renderToString } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import bg from '../../../../messages/bg.json';
import en from '../../../../messages/en.json';
import { buildStageColumn, type BoardCard, type BoardData } from '@/domain/opportunities/board';
import type { Stage } from '@/domain/stages/types';

vi.mock('@/app/(dashboard)/opportunities/actions', () => ({ moveOpportunityStageAction: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const { DealBoard } = await import('./deal-board');

const NOW = '2026-12-10T10:00:00Z';
const ME = 'user-me';
const OTHER = 'user-other';

const stage = (id: string, name: string, sort_order: number, terminal_type: Stage['terminal_type'] = null): Stage => ({
  id, agency_id: 'a1', name, sort_order, is_terminal: terminal_type !== null, terminal_type, created_at: '', updated_at: '',
});
const STAGES = [stage('s-new', 'New', 1), stage('s-active', 'Active', 2), stage('s-won', 'Won', 8, 'won'), stage('s-lost', 'Lost', 9, 'lost')];

function card(id: string, over: Partial<BoardCard> = {}): BoardCard {
  return {
    id, title: `Deal ${id}`, type: 'buyer', stageId: 's-new', assignedTo: ME, contactName: 'Ivan Petrov', value: 100000,
    currency: 'EUR', nextActionAt: null, state: 'none', closedAt: null, ...over,
  };
}

function data(cards: BoardCard[], closed: BoardCard[] = []): BoardData {
  return {
    columns: [buildStageColumn('s-new', cards), buildStageColumn('s-active', [])],
    terminals: [
      { stageId: 's-won', terminalType: 'won', cards: closed, count: closed.length },
      { stageId: 's-lost', terminalType: 'lost', cards: [], count: 0 },
    ],
  };
}

function render(board: BoardData, role: string, locale: 'en' | 'bg' = 'en') {
  return renderToString(
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : bg} timeZone="Europe/Sofia" now={new Date(NOW)}>
      <DealBoard
        data={board}
        stages={STAGES}
        viewer={{ userId: ME, role }}
        ownerNames={{ [ME]: 'Maria Koleva', [OTHER]: 'Georgi Nikolov' }}
        now={NOW}
        timeZone="Europe/Sofia"
        currency="EUR"
      />
    </NextIntlClientProvider>,
  );
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const handles = (html: string) => html.match(/aria-label="Drag [^"]+ to another stage"/g) ?? [];

describe('DealBoard: who can move a card (O7)', () => {
  const board = data([card('mine'), card('theirs', { assignedTo: OTHER })]);

  it('gives a broker a drag handle and a move menu on their own card only', () => {
    const html = render(board, 'broker');
    expect(handles(html)).toEqual(['aria-label="Drag Deal mine to another stage"']);
    expect(html).toContain('aria-label="Move Deal mine to another stage"');
    expect(html).not.toContain('Move Deal theirs');
    expect(html).toContain('Deal theirs');
  });

  it('gives a manager a handle on every card', () => {
    expect(handles(render(board, 'manager'))).toHaveLength(2);
  });
});

describe('DealBoard: columns and cards', () => {
  it('heads each column with its count and sum and lists the stages in order', () => {
    const html = render(data([card('a', { value: 1_200_000 }), card('b', { value: 900_000 }), card('c', { value: null })]), 'owner');
    const t = text(html);
    expect(t).toContain('3 deals');
    expect(t).toContain('€2.1M');
    expect(t).toContain('1 without a value');
    expect(t.indexOf('New')).toBeLessThan(t.indexOf('Active'));
    expect(t.indexOf('Active')).toBeLessThan(t.indexOf('Won'));
  });

  it('colours the next-action line: overdue, today, later, none', () => {
    const html = render(
      data([
        card('over', { state: 'overdue', nextActionAt: '2026-12-08T08:00:00Z' }),
        card('today', { state: 'today', nextActionAt: '2026-12-10T12:00:00Z' }),
        card('later', { state: 'later', nextActionAt: '2026-12-15T12:00:00Z' }),
        card('none'),
      ]),
      'owner',
    );
    expect(html).toMatch(/text-danger[^>]*>overdue 2 days</);
    expect(html).toMatch(/text-warning-ink[^>]*>today 02:00 PM</);
    expect(html).toMatch(/text-muted-foreground tabular-nums[^>]*>Dec 15</);
    expect(html).toMatch(/border-danger[^>]*>No next action</);
  });

  it('shows 50 cards and "Show more" for the rest', () => {
    const many = Array.from({ length: 53 }, (_, i) => card(`m${String(i).padStart(2, '0')}`));
    const html = render(data(many), 'owner');
    expect((html.match(/href="\/opportunities\/m\d+"/g) ?? []).length).toBe(50);
    expect(text(html)).toContain('53 deals');
    expect(text(html)).toContain('Show more (3)');
  });

  it('lists deals closed into a terminal stage on its drop target, with no handle', () => {
    const html = render(data([], [card('done', { stageId: 's-won', closedAt: '2026-12-05T10:00:00Z' })]), 'owner');
    expect(html).toContain('Deal done');
    expect(text(html)).toContain('Closed Dec 5');
    expect(handles(html)).toHaveLength(0);
  });

  it('renders in Bulgarian', () => {
    const html = render(data([card('a')]), 'owner', 'bg');
    expect(text(html)).toContain('Няма следващо действие');
    expect(text(html)).toContain('1 сделка');
  });
});
