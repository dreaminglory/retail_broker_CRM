import { describe, expect, it } from 'vitest';
import { buildFunnel, buildSources } from './funnel';

const rows = (...deals: number[]) =>
  (['created', 'viewing', 'offer', 'deposit', 'won'] as const).map((step, i) => ({ step, stepOrder: i + 1, deals: deals[i] }));

describe('buildFunnel', () => {
  it('gives each step its share of the previous one and the overall created-to-won share', () => {
    const f = buildFunnel(rows(100, 60, 30, 12, 6));
    expect(f.steps.map((s) => s.deals)).toEqual([100, 60, 30, 12, 6]);
    expect(f.steps[0].ofPrevious).toBeNull();
    expect(f.steps.slice(1).map((s) => s.ofPrevious)).toEqual([0.6, 0.5, 0.4, 0.5]);
    expect(f.overall).toBeCloseTo(0.06);
  });

  it('handles an empty cohort: every share is 0, never NaN', () => {
    const f = buildFunnel(rows(0, 0, 0, 0, 0));
    expect(f.steps.slice(1).map((s) => s.ofPrevious)).toEqual([0, 0, 0, 0]);
    expect(f.overall).toBe(0);
  });

  it('handles a step after an empty one', () => {
    const f = buildFunnel(rows(5, 0, 0, 0, 0));
    expect(f.steps[1].ofPrevious).toBe(0);
    expect(f.steps[2].ofPrevious).toBe(0);
  });

  it('sorts by step order whatever the input order', () => {
    const f = buildFunnel([...rows(10, 5, 4, 3, 2)].reverse());
    expect(f.steps.map((s) => s.step)).toEqual(['created', 'viewing', 'offer', 'deposit', 'won']);
  });

  it('returns an empty funnel for no rows', () => {
    expect(buildFunnel([])).toEqual({ steps: [], overall: 0 });
  });
});

describe('buildSources', () => {
  it('gives each source its share of all new inquiries', () => {
    const s = buildSources([
      { sourceId: 'a', sourceName: 'Imot.bg', inquiries: 3, becameDeal: 1 },
      { sourceId: null, sourceName: null, inquiries: 1, becameDeal: 0 },
    ]);
    expect(s.total).toBe(4);
    expect(s.rows.map((r) => r.share)).toEqual([0.75, 0.25]);
  });

  it('handles no inquiries', () => {
    expect(buildSources([])).toEqual({ rows: [], total: 0 });
    expect(buildSources([{ sourceId: 'a', sourceName: 'X', inquiries: 0, becameDeal: 0 }]).rows[0].share).toBe(0);
  });
});
