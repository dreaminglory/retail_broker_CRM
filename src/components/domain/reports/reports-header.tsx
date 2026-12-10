import { useTranslations } from 'next-intl';
import { DEFAULT_BROKER_SORT, type BrokerSort } from '@/domain/reports/broker-table';
import type { DateSpan, ReportPeriod } from '@/domain/reports/periods';
import { PeriodSwitch } from './period-switch';
import { usePeriodLabels } from './use-period-labels';

/** Отчети's title, the span and its comparison, and the period switch (which keeps the sort). */
export function ReportsHeader({
  period,
  span,
  comparison,
  sort,
}: {
  period: ReportPeriod;
  span: DateSpan;
  comparison: DateSpan;
  sort: BrokerSort;
}) {
  const t = useTranslations('Reports');
  const { subtitle } = usePeriodLabels(period, span, comparison);
  const isDefault = sort.sort === DEFAULT_BROKER_SORT.sort && sort.dir === DEFAULT_BROKER_SORT.dir;

  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-display text-ink">{t('title')}</h1>
        <p className="mt-1 text-body text-muted-foreground first-letter:uppercase">{subtitle}</p>
      </div>
      <div data-print-hide>
        <PeriodSwitch basePath="/reports" period={period} extra={isDefault ? undefined : { sort: sort.sort, dir: sort.dir }} />
      </div>
    </div>
  );
}
