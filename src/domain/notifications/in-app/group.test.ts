import { describe, expect, it } from 'vitest';
import { groupNotifications, groupSpan } from './group';
import type { NotificationRow } from './types';

const MANAGER = 'm';
const OWNER = 'o';

function row(id: string, overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id,
    kind: 'deal_assigned',
    entity_type: 'opportunity',
    entity_id: `e-${id}`,
    actor_id: MANAGER,
    created_at: '2026-12-08T10:00:00.000Z',
    read_at: null,
    ...overrides,
  };
}

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 8, 10, 0, seconds)).toISOString();

describe('groupNotifications', () => {
  it('keeps rows of different kinds or actors apart', () => {
    const groups = groupNotifications([
      row('1', { created_at: at(30) }),
      row('2', { created_at: at(20), kind: 'task_assigned', entity_type: 'task' }),
      row('3', { created_at: at(10), actor_id: OWNER }),
    ]);
    expect(groups.map((group) => group.map((r) => r.id))).toEqual([['1'], ['2'], ['3']]);
  });

  it('groups 12 handed-over deals from one actor within a minute into one line', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(String(i), { created_at: at(40 - i * 2) }));
    expect(groupNotifications(rows)).toEqual([rows]);
  });

  it('starts a new line when the rows are more than a minute apart', () => {
    const rows = [
      row('a', { created_at: '2026-12-08T10:02:00.000Z' }),
      row('b', { created_at: '2026-12-08T10:01:30.000Z' }),
      row('c', { created_at: '2026-12-08T10:00:30.000Z' }),
    ];
    expect(groupNotifications(rows).map((group) => group.map((r) => r.id))).toEqual([['a', 'b'], ['c']]);
  });

  it('only groups rows that follow each other, newest first', () => {
    const rows = [
      row('1', { created_at: at(30) }),
      row('2', { created_at: at(25), kind: 'task_assigned', entity_type: 'task' }),
      row('3', { created_at: at(20) }),
    ];
    expect(groupNotifications(rows).map((group) => group.map((r) => r.id))).toEqual([['1'], ['2'], ['3']]);
  });

  it('never groups rows without an actor', () => {
    const rows = [row('1', { actor_id: null }), row('2', { actor_id: null })];
    expect(groupNotifications(rows)).toHaveLength(2);
  });
});

describe('groupSpan', () => {
  it('is null for a single row', () => {
    expect(groupSpan([row('1')], false)).toBeNull();
  });

  it('runs from the oldest to the newest row read', () => {
    const span = groupSpan([row('1', { created_at: at(30) }), row('2', { created_at: at(5) })], false);
    expect(span).toEqual({ kind: 'deal_assigned', actorId: MANAGER, from: at(5), to: at(30) });
  });

  it('reaches back the whole grouping minute when the read limit cut the group off', () => {
    const span = groupSpan([row('1', { created_at: at(59) }), row('2', { created_at: at(50) })], true);
    expect(span).toEqual({ kind: 'deal_assigned', actorId: MANAGER, from: at(-1), to: at(59) });
  });
});
