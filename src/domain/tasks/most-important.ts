/**
 * "Най-важно сега" on Today (spec work-views rule 7, FR-TOD-08): one item, by a fixed order.
 * (a) My oldest `new` inquiry that has waited longer than the "Unassigned inquiry" threshold;
 * else (b) my most overdue task; else (c) my next task due today; else nothing.
 * Within each, the earliest time wins; a hot deal breaks a tie on the same time, then the id
 * (founder decision 4, 2026-11-29).
 */

import type { Temperature } from '@/domain/opportunities/types';

type InquiryLike = { id: string; received_at: string; assigned_to: string | null };
type TaskLike = { id: string; due_at: string | null; opportunity_id: string | null };

export type MostImportantInput<I extends InquiryLike = InquiryLike, T extends TaskLike = TaskLike> = {
  userId: string;
  newInquiries: readonly I[];
  overdue: readonly T[];
  dueToday: readonly T[];
  /** Temperatures of the tasks' deals, by deal id. */
  dealTemperature: Readonly<Record<string, Temperature | null>>;
  thresholdMinutes: number;
  now: Date;
};

export type MostImportant<I extends InquiryLike = InquiryLike, T extends TaskLike = TaskLike> =
  | { kind: 'inquiry'; item: I }
  | { kind: 'overdue' | 'today'; item: T };

type Ranked<X> = { item: X; hot: boolean; at: string };

function first<X extends { id: string }>(candidates: Ranked<X>[]): X | undefined {
  return [...candidates].sort(
    (a, b) =>
      a.at.localeCompare(b.at) ||
      Number(b.hot) - Number(a.hot) ||
      a.item.id.localeCompare(b.item.id),
  )[0]?.item;
}

export function pickMostImportant<I extends InquiryLike, T extends TaskLike>(
  input: MostImportantInput<I, T>,
): MostImportant<I, T> | null {
  const waitedSince = new Date(input.now.getTime() - input.thresholdMinutes * 60_000).getTime();
  const inquiry = first(
    input.newInquiries
      .filter((inq) => inq.assigned_to === input.userId && new Date(inq.received_at).getTime() < waitedSince)
      // ISO instants from the database compare as text only in one format; compare as times.
      .map((inq) => ({ item: inq, hot: false, at: new Date(inq.received_at).toISOString() })),
  );
  if (inquiry) return { kind: 'inquiry', item: inquiry };

  const rank = (tasks: readonly T[]) =>
    tasks
      .filter((task) => task.due_at)
      .map((task) => ({
        item: task,
        hot: !!task.opportunity_id && input.dealTemperature[task.opportunity_id] === 'hot',
        at: new Date(task.due_at!).toISOString(),
      }));

  const overdue = first(rank(input.overdue));
  if (overdue) return { kind: 'overdue', item: overdue };

  const today = first(rank(input.dueToday));
  return today ? { kind: 'today', item: today } : null;
}
