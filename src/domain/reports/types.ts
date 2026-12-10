import type { Delta, DateSpan, ReportPeriod } from './periods';

/** One row of `report_kpis`. Money is in EUR; speed in seconds (null when nobody was contacted). */
export type KpiRow = {
  wonCount: number;
  wonValue: number;
  wonWithoutValue: number;
  newInquiries: number;
  viewingsDone: number;
  medianSpeedSeconds: number | null;
  uncontacted: number;
};

/** One month of `report_won_by_month`; `month` is the first day, `YYYY-MM-DD`. */
export type WonMonthRow = {
  month: string;
  wonCount: number;
  wonValue: number;
  wonWithoutValue: number;
};

export const FUNNEL_STEPS = ['created', 'viewing', 'offer', 'deposit', 'won'] as const;
export type FunnelStepKey = (typeof FUNNEL_STEPS)[number];

export type FunnelRow = { step: FunnelStepKey; stepOrder: number; deals: number };

/** `report_portfolio_health`; the two unowned counts are null for a broker (they see their own 60+ only). */
export type PortfolioHealth = {
  onMarket60: number;
  unownedProperties: number | null;
  unownedContacts: number | null;
};

/** One active member's row of `report_workload_today` (the Today definitions, FR-TOD-05). */
export type WorkloadRow = {
  memberId: string;
  name: string;
  dueToday: number;
  overdue: number;
  noNextAction: number;
};

/** `sourceId` null = "no source". */
export type SourceRow = {
  sourceId: string | null;
  sourceName: string | null;
  inquiries: number;
  becameDeal: number;
};

/** A tile's figure, the comparison period's figure and the change between them. */
export type Tile = { value: number | null; previous: number | null; delta: Delta };

export type DashboardTiles = {
  won: Tile;
  wonValue: Tile & { withoutValue: number };
  newInquiries: Tile;
  viewings: Tile;
  speed: Tile & { uncontacted: number };
};

export type FunnelStepView = FunnelRow & {
  /** Share of the previous step, 0..1; null for the first step. 0 when the previous step is 0. */
  ofPrevious: number | null;
};
export type FunnelView = { steps: FunnelStepView[]; /** created -> won, 0..1 */ overall: number };

export type SourceView = SourceRow & { /** Share of all new inquiries, 0..1 */ share: number };
export type SourcesView = { rows: SourceView[]; total: number };

export type DashboardData = {
  period: ReportPeriod;
  span: DateSpan;
  comparison: DateSpan;
  tiles: DashboardTiles;
  wonByMonth: WonMonthRow[];
  funnel: FunnelView;
  sources: SourcesView;
};
