import type { FunnelRow, FunnelView, SourceRow, SourcesView } from './types';

/** `part / whole` as 0..1; 0 when `whole` is 0 (never NaN or Infinity). */
function share(part: number, whole: number): number {
  return whole > 0 ? part / whole : 0;
}

/** Each step's share of the previous one, and created -> won overall (decision 10). */
export function buildFunnel(rows: readonly FunnelRow[]): FunnelView {
  const sorted = [...rows].sort((a, b) => a.stepOrder - b.stepOrder);
  const steps = sorted.map((row, i) => ({
    ...row,
    ofPrevious: i === 0 ? null : share(row.deals, sorted[i - 1].deals),
  }));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return { steps, overall: first && last ? share(last.deals, first.deals) : 0 };
}

/** Each source's share of all new inquiries; the order is the one given (most first). */
export function buildSources(rows: readonly SourceRow[]): SourcesView {
  const total = rows.reduce((sum, row) => sum + row.inquiries, 0);
  return { rows: rows.map((row) => ({ ...row, share: share(row.inquiries, total) })), total };
}
