import { describe, expect, it } from 'vitest';
import {
  buildStageColumn,
  applyMoves,
  canMoveDeal,
  nextActionState,
  overdueDays,
  rollbackMove,
  sortBoardCards,
  sumValues,
  type BoardCard,
} from './board';

const TZ = 'Europe/Sofia';
// 12:00 in Sofia (UTC+2 in December), so agency midnight is 22:00Z.
const NOW = new Date('2026-12-10T10:00:00Z');

function card(id: string, state: BoardCard['state'], nextActionAt: string | null, value: number | null = null): BoardCard {
  return {
    id, title: id, type: 'buyer', stageId: 's1', assignedTo: null, contactName: null,
    value, currency: 'EUR', nextActionAt, state, closedAt: null,
  };
}

describe('nextActionState', () => {
  it('is none without a pending task', () => {
    expect(nextActionState(null, TZ, NOW)).toBe('none');
  });
  it('is overdue before now', () => {
    expect(nextActionState('2026-12-10T09:59:00Z', TZ, NOW)).toBe('overdue');
  });
  it('is today from now to agency midnight', () => {
    expect(nextActionState('2026-12-10T10:00:00Z', TZ, NOW)).toBe('today');
    expect(nextActionState('2026-12-10T21:59:00Z', TZ, NOW)).toBe('today');
  });
  it('is later from agency midnight (not UTC midnight)', () => {
    expect(nextActionState('2026-12-10T22:00:00Z', TZ, NOW)).toBe('later');
    expect(nextActionState('2026-12-12T08:00:00Z', TZ, NOW)).toBe('later');
  });
});

describe('sortBoardCards', () => {
  it('orders overdue, none, today, later, then by next action', () => {
    const sorted = sortBoardCards([
      card('later-2', 'later', '2026-12-15T08:00:00Z'),
      card('today', 'today', '2026-12-10T15:00:00Z'),
      card('none', 'none', null),
      card('over-new', 'overdue', '2026-12-10T08:00:00Z'),
      card('later-1', 'later', '2026-12-11T08:00:00Z'),
      card('over-old', 'overdue', '2026-12-08T08:00:00Z'),
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['over-old', 'over-new', 'none', 'today', 'later-1', 'later-2']);
  });

  it('does not change its input and is stable on ties', () => {
    const input = [card('b', 'none', null), card('a', 'none', null)];
    expect(sortBoardCards(input).map((c) => c.id)).toEqual(['a', 'b']);
    expect(input.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('sumValues and buildStageColumn', () => {
  it('sums known values and counts deals without one', () => {
    expect(sumValues([100, null, 250.5, null])).toEqual({ sum: 350.5, withoutValue: 2 });
    expect(sumValues([])).toEqual({ sum: 0, withoutValue: 0 });
  });

  it('counts, sums and sorts a column', () => {
    const column = buildStageColumn('s1', [card('a', 'later', '2026-12-20T08:00:00Z', 100), card('b', 'none', null, null)]);
    expect(column).toMatchObject({ stageId: 's1', count: 2, sum: 100, withoutValue: 1 });
    expect(column.cards.map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('canMoveDeal', () => {
  it('lets owners and managers move any deal', () => {
    expect(canMoveDeal({ userId: 'u1', role: 'owner' }, 'u2')).toBe(true);
    expect(canMoveDeal({ userId: 'u1', role: 'manager' }, null)).toBe(true);
  });
  it('lets a broker move only their own', () => {
    expect(canMoveDeal({ userId: 'u1', role: 'broker' }, 'u1')).toBe(true);
    expect(canMoveDeal({ userId: 'u1', role: 'broker' }, 'u2')).toBe(false);
    expect(canMoveDeal({ userId: 'u1', role: 'broker' }, null)).toBe(false);
  });
});

describe('overdueDays', () => {
  it('counts whole days, 0 inside the first day', () => {
    expect(overdueDays('2026-12-10T09:00:00Z', NOW)).toBe(0);
    expect(overdueDays('2026-12-08T09:59:00Z', NOW)).toBe(2);
  });
});

describe('applyMoves', () => {
  const data = {
    columns: [
      buildStageColumn('s1', [card('a', 'none', null, 100), card('b', 'later', '2026-12-20T08:00:00Z', 50)]),
      buildStageColumn('s2', [card('c', 'none', null, 10)]),
    ],
    terminals: [{ stageId: 't1', terminalType: 'won' as const, cards: [], count: 0 }],
  };

  it('returns the data untouched without moves', () => {
    expect(applyMoves(data, {})).toBe(data);
  });

  it('moves a card between open columns and recounts both', () => {
    const next = applyMoves(data, { a: 's2' });
    expect(next.columns[0]).toMatchObject({ count: 1, sum: 50 });
    expect(next.columns[1]).toMatchObject({ count: 2, sum: 110 });
    expect(next.columns[1].cards.find((c) => c.id === 'a')!.stageId).toBe('s2');
  });

  it('takes a card out of its column onto a terminal target', () => {
    const next = applyMoves(data, { b: 't1' });
    expect(next.columns[0].cards.map((c) => c.id)).toEqual(['a']);
    expect(next.terminals[0]).toMatchObject({ count: 1 });
    expect(next.terminals[0].cards.map((c) => c.id)).toEqual(['b']);
  });
});

describe('rollbackMove', () => {
  it('puts the card back where it was before the failed move', () => {
    expect(rollbackMove({ a: 's-b', x: 's-x' }, 'a', 's-b', undefined)).toEqual({ x: 's-x' });
    expect(rollbackMove({ a: 's-c' }, 'a', 's-c', 's-b')).toEqual({ a: 's-b' });
  });

  it('keeps a later move of the same card when an earlier one fails', () => {
    // A → B, then B → C before the first save returns; the A → B save fails.
    const moves = { a: 's-c' };
    expect(rollbackMove(moves, 'a', 's-b', undefined)).toBe(moves);
  });
});
