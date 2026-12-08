import { describe, expect, it } from 'vitest';
import { assembleRecent, recentHref } from './assemble';
import type { RecentItem, RecentView } from './types';

const view = (entity_type: RecentView['entity_type'], entity_id: string, minutesAgo: number): RecentView => ({
  entity_type,
  entity_id,
  viewed_at: new Date(Date.UTC(2026, 11, 8, 12, 0) - minutesAgo * 60_000).toISOString(),
});

const item = (type: RecentItem['type'], id: string): Omit<RecentItem, 'viewedAt'> => ({
  type,
  id,
  title: id,
  detail: type === 'opportunity' ? { type, dealType: 'buyer' } : { type: 'contact', role: null },
});

describe('assembleRecent', () => {
  it('keeps the views order (newest first) and attaches the time', () => {
    const resolved = new Map([
      ['opportunity:d1', item('opportunity', 'd1')],
      ['contact:c1', item('contact', 'c1')],
    ]);
    const result = assembleRecent([view('opportunity', 'd1', 1), view('contact', 'c1', 5)], resolved, 5);
    expect(result.map((r) => r.id)).toEqual(['d1', 'c1']);
    expect(result[0].viewedAt).toBe('2026-12-08T11:59:00.000Z');
  });

  it('skips a view whose record no longer resolves (merged, deleted, another agency)', () => {
    const resolved = new Map([['contact:c2', item('contact', 'c2')]]);
    const result = assembleRecent([view('contact', 'gone', 1), view('contact', 'c2', 2)], resolved, 5);
    expect(result.map((r) => r.id)).toEqual(['c2']);
  });

  it('fills the limit from older views when newer ones drop out', () => {
    const views = Array.from({ length: 8 }, (_, n) => view('contact', `c${n}`, n));
    const resolved = new Map(views.filter((_, n) => n !== 0 && n !== 2).map((v) => [`contact:${v.entity_id}`, item('contact', v.entity_id)]));
    expect(assembleRecent(views, resolved, 5).map((r) => r.id)).toEqual(['c1', 'c3', 'c4', 'c5', 'c6']);
  });
});

describe('recentHref', () => {
  it('links each type to its page', () => {
    expect(recentHref('contact', 'x')).toBe('/contacts/x');
    expect(recentHref('opportunity', 'x')).toBe('/opportunities/x');
    expect(recentHref('property', 'x')).toBe('/properties/x');
    expect(recentHref('inquiry', 'x')).toBe('/inquiries?id=x');
  });
});
