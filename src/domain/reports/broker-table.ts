/** One row of `report_broker_table`; the agency total has `isTotal` and no member. */
export type BrokerRow = {
  memberId: string | null;
  isTotal: boolean;
  name: string | null;
  wonCount: number;
  wonValue: number;
  wonWithoutValue: number;
  lostCount: number;
  newDeals: number;
  calls: number;
  viewingsDone: number;
  /** Seconds; null when nobody was contacted. */
  medianSpeedSeconds: number | null;
  /** 0..1; null when nothing closed. */
  winRate: number | null;
};

export const BROKER_SORT_COLUMNS = ['won', 'value', 'newDeals', 'calls', 'viewings', 'speed', 'winRate'] as const;
export type BrokerSortColumn = (typeof BROKER_SORT_COLUMNS)[number];
export type SortDirection = 'asc' | 'desc';
export type BrokerSort = { sort: BrokerSortColumn; dir: SortDirection };

export const DEFAULT_BROKER_SORT: BrokerSort = { sort: 'won', dir: 'desc' };

const VALUE_OF: Record<BrokerSortColumn, (row: BrokerRow) => number | null> = {
  won: (r) => r.wonCount,
  value: (r) => r.wonValue,
  newDeals: (r) => r.newDeals,
  calls: (r) => r.calls,
  viewings: (r) => r.viewingsDone,
  speed: (r) => r.medianSpeedSeconds,
  winRate: (r) => r.winRate,
};

/** The figure of `column` for a row; null when there is none (speed, win rate). */
export function brokerColumnValue(row: BrokerRow, column: BrokerSortColumn): number | null {
  return VALUE_OF[column](row);
}

/**
 * Member rows ordered by one column. A sort, not a ranking: ties and rows without a figure
 * (null speed or win rate) follow by name, and rows without a figure come last in either
 * direction. Does not mutate `rows`.
 */
export function sortBrokerRows(rows: readonly BrokerRow[], { sort, dir }: BrokerSort): BrokerRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = brokerColumnValue(a, sort);
    const y = brokerColumnValue(b, sort);
    if (x === null && y !== null) return 1;
    if (y === null && x !== null) return -1;
    if (x !== null && y !== null && x !== y) return (x - y) * sign;
    return (a.name ?? '').localeCompare(b.name ?? '');
  });
}

export type BrokerTableData = {
  total: BrokerRow;
  /** Members in the chosen order; a broker gets only their own row. */
  rows: BrokerRow[];
  /** The previous period's total and member rows by member id; only for a broker (decision 2). */
  previous: { total: BrokerRow | null; byMember: Record<string, BrokerRow> } | null;
  sort: BrokerSort;
};
