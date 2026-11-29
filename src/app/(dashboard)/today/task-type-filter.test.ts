import { describe, expect, it } from 'vitest';
import type { TaskType } from '@/domain/tasks/types';
import { countByType, filterByType, parseTaskTypeTab, todaySummary } from './task-type-filter';

const task = (id: string, task_type: TaskType | null) => ({ id, task_type });

describe('task-type tabs (spec work-views rule 10, FR-TOD-07)', () => {
  const onScreen = [
    task('a', 'call'),
    task('b', 'call'),
    task('c', 'viewing'),
    task('d', 'meeting'),
    task('e', 'email'),
    task('f', 'other'),
    task('g', null),
    task('h', 'follow_up'),
  ];

  it('counts calls, viewings and follow-ups; everything is under Всички', () => {
    expect(countByType(onScreen)).toEqual({ all: 8, call: 2, viewing: 1, follow_up: 1 });
  });

  it('filters to one type and keeps the order; Всички keeps all', () => {
    expect(filterByType(onScreen, 'call').map((t) => t.id)).toEqual(['a', 'b']);
    expect(filterByType(onScreen, 'follow_up').map((t) => t.id)).toEqual(['h']);
    expect(filterByType(onScreen, 'all')).toBe(onScreen);
  });

  it('puts meeting, email, other and untyped tasks under Всички only', () => {
    for (const tab of ['call', 'viewing', 'follow_up'] as const) {
      expect(filterByType(onScreen, tab).map((t) => t.id)).not.toEqual(expect.arrayContaining(['d', 'e', 'f', 'g']));
    }
  });

  it('reads ?type=, falling back to Всички for a missing or unknown value', () => {
    expect(parseTaskTypeTab('call')).toBe('call');
    expect(parseTaskTypeTab('viewing')).toBe('viewing');
    expect(parseTaskTypeTab('follow_up')).toBe('follow_up');
    expect(parseTaskTypeTab(undefined)).toBe('all');
    expect(parseTaskTypeTab('meeting')).toBe('all');
    expect(parseTaskTypeTab('nonsense')).toBe('all');
    expect(parseTaskTypeTab(['viewing', 'call'])).toBe('viewing');
  });
});

describe('todaySummary (spec work-views rule 8)', () => {
  it('counts tasks overdue or due today, the late ones, viewings among them and deals without a next step', () => {
    const summary = todaySummary({
      overdue: [task('a', 'call'), task('b', 'viewing')],
      dueToday: [task('c', 'viewing'), task('d', 'call'), task('e', null)],
      atRisk: [{ id: 'x' }, { id: 'y' }, { id: 'z' }],
    });
    expect(summary).toEqual({ tasks: 5, late: 2, viewings: 2, noNextStep: 3 });
  });

  it('is all zeros on an empty day', () => {
    expect(todaySummary({ overdue: [], dueToday: [], atRisk: [] })).toEqual({
      tasks: 0,
      late: 0,
      viewings: 0,
      noNextStep: 0,
    });
  });
});
