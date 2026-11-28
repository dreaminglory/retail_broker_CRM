import { describe, expect, it } from 'vitest';
import { hasOpenWork, openWorkParts } from './open-work';

describe('openWorkParts', () => {
  it('lists the kinds with work, in the dialog order, leaving out zeros', () => {
    expect(openWorkParts({ deals: 12, inquiries: 0, properties: 4, tasks: 27 })).toEqual([
      { kind: 'deals', count: 12 },
      { kind: 'properties', count: 4 },
      { kind: 'tasks', count: 27 },
    ]);
  });

  it('is empty when there is no open work', () => {
    expect(openWorkParts({ deals: 0, inquiries: 0, properties: 0, tasks: 0 })).toEqual([]);
    expect(hasOpenWork({ deals: 0, inquiries: 0, properties: 0, tasks: 0 })).toBe(false);
    expect(hasOpenWork({ deals: 0, inquiries: 1, properties: 0, tasks: 0 })).toBe(true);
  });
});
