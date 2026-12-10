import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { REPORT_PERIODS, type ReportPeriod } from '@/domain/reports/periods';
import { cn } from '@/lib/utils';
import { reportHref } from './report-href';

/**
 * Седмица · Месец · Тримесечие · Година (dashboard.png): plain links, so the period is in the
 * URL and the page stays a Server Component. The broker stays when the period changes.
 */
export function PeriodSwitch({
  basePath,
  period,
  broker = null,
  extra,
}: {
  basePath: string;
  period: ReportPeriod;
  broker?: string | null;
  /** Params that stay when the period changes (Отчети's sort). */
  extra?: Readonly<Record<string, string>>;
}) {
  const t = useTranslations('Dashboard.report.period');
  return (
    <nav aria-label={t('label')} className="inline-flex rounded-lg border border-border bg-surface p-1">
      {REPORT_PERIODS.map((value) => {
        const active = value === period;
        return (
          <Link
            key={value}
            href={reportHref(basePath, value, broker, extra)}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'rounded-md px-3 py-1.5 text-body transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
              active ? 'bg-info-soft font-semibold text-primary' : 'text-muted-foreground hover:text-ink',
            )}
          >
            {t(value)}
          </Link>
        );
      })}
    </nav>
  );
}
