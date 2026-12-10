import { describe, expect, it } from 'vitest';
import { BROKER_SORT_COLUMNS, sortBrokerRows, type BrokerRow } from './broker-table';
import { brokerTableParamsSchema } from './validation';

const base: BrokerRow = {
  memberId: 'x', isTotal: false, name: 'A', wonCount: 0, wonValue: 0, wonWithoutValue: 0, lostCount: 0,
  newDeals: 0, calls: 0, viewingsDone: 0, medianSpeedSeconds: null, winRate: null,
};
const r = (name: string, over: Partial<BrokerRow>): BrokerRow => ({ ...base, memberId: name, name, ...over });

const rows = [
  r('Борис', { wonCount: 2, wonValue: 50, newDeals: 9, calls: 10, viewingsDone: 1, medianSpeedSeconds: 600, winRate: 0.5 }),
  r('Ана', { wonCount: 2, wonValue: 300, newDeals: 3, calls: 40, viewingsDone: 7, medianSpeedSeconds: 60, winRate: 0.25 }),
  r('Вяра', { wonCount: 0, wonValue: 0, newDeals: 5, calls: 20, viewingsDone: 3, medianSpeedSeconds: null, winRate: null }),
];
const names = (list: BrokerRow[]) => list.map((x) => x.name);

describe('sortBrokerRows', () => {
  it('sorts each column by its figure, both directions', () => {
    const expected: Record<string, [string[], string[]]> = {
      won: [['Ана', 'Борис', 'Вяра'], ['Вяра', 'Ана', 'Борис']],
      value: [['Ана', 'Борис', 'Вяра'], ['Вяра', 'Борис', 'Ана']],
      newDeals: [['Борис', 'Вяра', 'Ана'], ['Ана', 'Вяра', 'Борис']],
      calls: [['Ана', 'Вяра', 'Борис'], ['Борис', 'Вяра', 'Ана']],
      viewings: [['Ана', 'Вяра', 'Борис'], ['Борис', 'Вяра', 'Ана']],
      speed: [['Борис', 'Ана', 'Вяра'], ['Ана', 'Борис', 'Вяра']],
      winRate: [['Борис', 'Ана', 'Вяра'], ['Ана', 'Борис', 'Вяра']],
    };
    for (const sort of BROKER_SORT_COLUMNS) {
      expect(names(sortBrokerRows(rows, { sort, dir: 'desc' })), `${sort} desc`).toEqual(expected[sort][0]);
      expect(names(sortBrokerRows(rows, { sort, dir: 'asc' })), `${sort} asc`).toEqual(expected[sort][1]);
    }
  });

  it('breaks ties by name and does not mutate the input', () => {
    const copy = [...rows];
    expect(names(sortBrokerRows(rows, { sort: 'won', dir: 'desc' }))).toEqual(['Ана', 'Борис', 'Вяра']);
    expect(rows).toEqual(copy);
  });
});

describe('brokerTableParamsSchema', () => {
  it('defaults to Спечелени, descending, month', () => {
    expect(brokerTableParamsSchema.parse({})).toEqual({ period: 'month', sort: 'won', dir: 'desc' });
  });
  it('falls back on anything invalid and takes the first of a repeat', () => {
    expect(brokerTableParamsSchema.parse({ period: 'x', sort: 'rank', dir: 'up' })).toEqual({ period: 'month', sort: 'won', dir: 'desc' });
    expect(brokerTableParamsSchema.parse({ period: 'year', sort: ['calls', 'won'], dir: ['asc'] })).toEqual({ period: 'year', sort: 'calls', dir: 'asc' });
  });
});
