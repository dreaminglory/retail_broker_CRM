import { useFormatter, useTranslations } from 'next-intl';
import type { FunnelView } from '@/domain/reports/types';
import { BarRow, ReportBlock } from './report-block';

/** Фуния на сделките: a cohort, each step with its count and its share of the step before. */
export function Funnel({ funnel }: { funnel: FunnelView }) {
  const t = useTranslations('Dashboard.report.funnel');
  const format = useFormatter();
  const percent = (ratio: number) => format.number(ratio, { style: 'percent', maximumFractionDigits: 1 });
  const first = funnel.steps[0]?.deals ?? 0;

  return (
    <ReportBlock id="report-funnel" title={t('title')} note={t('cohort')}>
      <ul className="space-y-3">
        {funnel.steps.map((step) => (
          <BarRow
            key={step.step}
            label={t(`steps.${step.step}`)}
            ratio={first > 0 ? step.deals / first : 0}
            display={format.number(step.deals)}
            trailing={step.ofPrevious === null ? undefined : percent(step.ofPrevious)}
          />
        ))}
      </ul>
      <p className="mt-4 text-small text-muted-foreground tabular-nums">
        {t('overall')}: <strong className="text-ink">{percent(funnel.overall)}</strong>
      </p>
      <p className="mt-1 text-small text-muted-foreground">{t('note')}</p>
    </ReportBlock>
  );
}
