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
