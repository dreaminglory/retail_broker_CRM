/**
 * Today's task-type tabs and summary line (spec work-views rules 8 and 10, FR-TOD-07).
 * Pure, so the page (server) and the client share them.
 */

import type { TaskType } from '@/domain/tasks/types';
import { parseChoice } from '@/lib/url-state';

/** Всички · Обаждания · Огледи · Последващи. `meeting`, `email` and `other` are under Всички only. */
export const TASK_TYPE_TABS = ['all', 'call', 'viewing', 'follow_up'] as const;
export type TaskTypeTab = (typeof TASK_TYPE_TABS)[number];

type Typed = { task_type: TaskType | null };

/** `?type=`; a missing or unknown value is Всички. */
export function parseTaskTypeTab(value: string | string[] | null | undefined): TaskTypeTab {
  return parseChoice(value, TASK_TYPE_TABS, 'all');
}

export function countByType(tasks: readonly Typed[]): Record<TaskTypeTab, number> {
  const counts: Record<TaskTypeTab, number> = { all: tasks.length, call: 0, viewing: 0, follow_up: 0 };
  for (const { task_type } of tasks) {
    if (task_type === 'call' || task_type === 'viewing' || task_type === 'follow_up') counts[task_type] += 1;
  }
  return counts;
}

export function filterByType<T extends Typed>(tasks: T[], tab: TaskTypeTab): T[] {
  return tab === 'all' ? tasks : tasks.filter((task) => task.task_type === tab);
}

export type TodaySummary = { tasks: number; late: number; viewings: number; noNextStep: number };

/**
 * "7 задачи · 2 закъснели · 2 огледа · 3 сделки без следваща стъпка": pending tasks overdue or
 * due today, the overdue ones, viewings among them, and at-risk deals. Zero parts are left out
 * by the caller.
 */
export function todaySummary({
  overdue,
  dueToday,
  atRisk,
}: {
  overdue: readonly Typed[];
  dueToday: readonly Typed[];
  atRisk: readonly unknown[];
}): TodaySummary {
  return {
    tasks: overdue.length + dueToday.length,
    late: overdue.length,
    viewings: countByType([...overdue, ...dueToday]).viewing,
    noNextStep: atRisk.length,
  };
}
