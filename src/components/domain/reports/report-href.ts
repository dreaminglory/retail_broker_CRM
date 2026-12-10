import type { ReportPeriod } from '@/domain/reports/periods';

export const DEFAULT_REPORT_PERIOD: ReportPeriod = 'month';

/** A Табло (or Отчети) URL for a period and broker; the defaults (month, everyone) stay out of it. */
export function reportHref(basePath: string, period: ReportPeriod, broker?: string | null): string {
  const params = new URLSearchParams();
  if (period !== DEFAULT_REPORT_PERIOD) params.set('period', period);
  if (broker) params.set('broker', broker);
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}
