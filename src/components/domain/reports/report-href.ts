import type { ReportPeriod } from '@/domain/reports/periods';

export const DEFAULT_REPORT_PERIOD: ReportPeriod = 'month';

/** A Табло (or Отчети) URL for a period and broker, plus any `extra` params (Отчети's sort); the defaults (month, everyone) stay out of it. */
export function reportHref(
  basePath: string,
  period: ReportPeriod,
  broker?: string | null,
  extra: Readonly<Record<string, string>> = {},
): string {
  const params = new URLSearchParams();
  if (period !== DEFAULT_REPORT_PERIOD) params.set('period', period);
  if (broker) params.set('broker', broker);
  for (const [name, value] of Object.entries(extra)) params.set(name, value);
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}
