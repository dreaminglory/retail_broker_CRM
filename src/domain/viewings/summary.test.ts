import { describe, expect, it } from 'vitest';
import { byProperty, chipByDeal, chipViewing, doneCount } from './summary';
import type { Viewing } from './types';

const v = (id: string, property_id: string, scheduled_at: string, status: Viewing['status']) =>
  ({ id, property_id, scheduled_at, status }) as Viewing;

describe('chipViewing (deal.png: "Оглед 20 ное")', () => {
  it('is the latest viewing that is not cancelled', () => {
    const list = [
      v('a', 'p', '2026-11-20T09:00:00Z', 'done'),
      v('b', 'p', '2026-11-25T09:00:00Z', 'cancelled'),
      v('c', 'p', '2026-11-18T09:00:00Z', 'no_show'),
    ];
    expect(chipViewing(list)?.id).toBe('a');
  });

  it('is a scheduled one ahead of a past one', () => {
    expect(chipViewing([v('a', 'p', '2026-11-20T09:00:00Z', 'done'), v('b', 'p', '2026-12-02T09:00:00Z', 'scheduled')])?.id).toBe('b');
  });

  it('is nothing when every viewing was cancelled', () => {
    expect(chipViewing([v('a', 'p', '2026-11-20T09:00:00Z', 'cancelled')])).toBeNull();
    expect(chipViewing([])).toBeNull();
  });
});

describe('byProperty and doneCount', () => {
  it('groups a deal\'s viewings by property, keeping their order', () => {
    const grouped = byProperty([v('a', 'p1', '2026-11-20T09:00:00Z', 'done'), v('b', 'p2', '2026-11-19T09:00:00Z', 'done'), v('c', 'p1', '2026-11-18T09:00:00Z', 'done')]);
    expect(grouped.get('p1')?.map((x) => x.id)).toEqual(['a', 'c']);
    expect(grouped.get('p2')?.map((x) => x.id)).toEqual(['b']);
  });

  it('counts the viewings that took place', () => {
    expect(doneCount([v('a', 'p', 'x', 'done'), v('b', 'p', 'x', 'no_show'), v('c', 'p', 'x', 'done'), v('d', 'p', 'x', 'scheduled')])).toBe(2);
  });
});

describe('chipByDeal (property-detail.png: the Купувачи rows)', () => {
  it("gives each deal's chip viewing time", () => {
    const rows = [
      { ...v('a', 'p', '2026-11-20T09:00:00Z', 'done'), opportunity_id: 'd1' },
      { ...v('b', 'p', '2026-11-22T09:00:00Z', 'cancelled'), opportunity_id: 'd1' },
      { ...v('c', 'p', '2026-11-21T09:00:00Z', 'scheduled'), opportunity_id: 'd2' },
    ];
    expect(chipByDeal(rows)).toEqual({ d1: '2026-11-20T09:00:00Z', d2: '2026-11-21T09:00:00Z' });
  });
});
