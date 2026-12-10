/**
 * The deal board's pure rules (manager-insight, FR-OPP-18): a card's next-action state, the card
 * order in a column and a column's sum. No I/O: the service feeds it rows, the UI renders them.
 */

import { getTodayWindows } from '@/lib/time/agency-day';
import type { OpportunityType } from './types';

/** `overdue` a pending task due before now, `today` due before agency midnight, `none` no pending task. */
export type BoardNextState = 'overdue' | 'today' | 'later' | 'none';

/** A deal as a board card: the smallest set the UI draws (a column may hold thousands). */
export type BoardCard = {
  id: string;
  title: string;
  type: OpportunityType;
  stageId: string;
  assignedTo: string | null;
  contactName: string | null;
  /** AD-085: the latest accepted offer's amount, else the expected value; null when neither. */
  value: number | null;
  currency: string;
  nextActionAt: string | null;
  state: BoardNextState;
  /** Closed deals only (the drop targets). */
  closedAt: string | null;
};

export type BoardStageColumn = {
  stageId: string;
  /** The deals in the column in card order: all of them, the UI shows 50 at a time. */
  cards: BoardCard[];
  count: number;
  /** The sum of the cards' values (EUR figures as stored; no conversion). */
  sum: number;
  withoutValue: number;
};

export type BoardTerminalColumn = {
  stageId: string;
  terminalType: 'won' | 'lost' | 'nurture';
  /** Deals closed into the stage in the last 30 days, newest first (at most 50). */
  cards: BoardCard[];
  count: number;
};

export type BoardData = {
  columns: BoardStageColumn[];
  terminals: BoardTerminalColumn[];
};

/** How many cards a column shows before "Покажи още", and the step after. */
export const BOARD_PAGE_SIZE = 50;

/** The days a closed deal stays on its terminal drop target. */
export const BOARD_CLOSED_DAYS = 30;

export function nextActionState(nextActionAt: string | null, timezone: string, now: Date = new Date()): BoardNextState {
  if (!nextActionAt) return 'none';
  const due = new Date(nextActionAt).getTime();
  const windows = getTodayWindows(timezone, now);
  if (due < now.getTime()) return 'overdue';
  if (due < new Date(windows.dueToday.before).getTime()) return 'today';
  return 'later';
}

const STATE_RANK: Record<BoardNextState, number> = { overdue: 0, none: 1, today: 2, later: 3 };

/** Overdue, none, today, later; then the earliest next action first; the id keeps the order stable. */
export function sortBoardCards<T extends Pick<BoardCard, 'id' | 'state' | 'nextActionAt'>>(cards: readonly T[]): T[] {
  return [...cards].sort((a, b) => {
    const byState = STATE_RANK[a.state] - STATE_RANK[b.state];
    if (byState !== 0) return byState;
    const at = a.nextActionAt ? new Date(a.nextActionAt).getTime() : 0;
    const bt = b.nextActionAt ? new Date(b.nextActionAt).getTime() : 0;
    if (at !== bt) return at - bt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** A column's figure: the sum of the known values and how many deals have none. */
export function sumValues(values: readonly (number | null)[]): { sum: number; withoutValue: number } {
  let sum = 0;
  let withoutValue = 0;
  for (const value of values) {
    if (value === null) withoutValue += 1;
    else sum += value;
  }
  return { sum, withoutValue };
}

/** A column of open-stage deals: sorted, counted and summed. */
export function buildStageColumn(stageId: string, cards: readonly BoardCard[]): BoardStageColumn {
  return { stageId, cards: sortBoardCards(cards), count: cards.length, ...sumValues(cards.map((c) => c.value)) };
}

/**
 * Whether the caller may move a deal on the board: its owner, or an owner or manager (the same
 * rule as `move_opportunity_stage`, O7, which refuses everyone else).
 */
export function canMoveDeal(viewer: { userId: string; role: string }, assignedTo: string | null): boolean {
  return viewer.role === 'owner' || viewer.role === 'manager' || assignedTo === viewer.userId;
}

/** Whole days a next action is overdue (0 within the first 24 hours), for "просрочено 2 дни". */
export function overdueDays(nextActionAt: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(nextActionAt).getTime()) / 86_400_000));
}

/**
 * Undoes a failed optimistic move: the card goes back to `before` (its move before this one, or
 * none). If the card has moved again since (`failedStageId` is no longer its move), the later move
 * stands and the moves are returned unchanged.
 */
export function rollbackMove(
  moves: Readonly<Record<string, string>>,
  cardId: string,
  failedStageId: string,
  before: string | undefined
): Readonly<Record<string, string>> {
  if (moves[cardId] !== failedStageId) return moves;
  const rest = { ...moves };
  delete rest[cardId];
  return before === undefined ? rest : { ...rest, [cardId]: before };
}

/**
 * Where a card lands when moved optimistically: every card of the open columns and the terminal
 * drop targets with `moves` (card id → stage id) applied, regrouped by stage. Pure, so the board
 * and its tests share one rule.
 */
export function applyMoves(data: BoardData, moves: Readonly<Record<string, string>>): BoardData {
  if (Object.keys(moves).length === 0) return data;
  const all = [...data.columns.flatMap((c) => c.cards), ...data.terminals.flatMap((t) => t.cards)];
  const byId = new Map(all.map((card) => [card.id, card]));
  const columns = data.columns.map((column) => {
    const staying = column.cards.filter((card) => !(card.id in moves) || moves[card.id] === column.stageId);
    const arriving = Object.entries(moves)
      .filter(([id, stageId]) => stageId === column.stageId && byId.has(id) && byId.get(id)!.stageId !== column.stageId)
      .map(([id]) => ({ ...byId.get(id)!, stageId: column.stageId }));
    return buildStageColumn(column.stageId, [...staying, ...arriving]);
  });
  const terminals = data.terminals.map((terminal) => {
    const arriving = Object.entries(moves)
      .filter(([id, stageId]) => stageId === terminal.stageId && byId.has(id) && !terminal.cards.some((c) => c.id === id))
      .map(([id]) => ({ ...byId.get(id)!, stageId: terminal.stageId }));
    return { ...terminal, cards: [...arriving, ...terminal.cards], count: terminal.count + arriving.length };
  });
  return { columns, terminals };
}
