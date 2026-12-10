import { useFormatter, useTranslations } from 'next-intl';
import type { SourcesView } from '@/domain/reports/types';
import { BarRow, ReportBlock } from './report-block';

/** Източници на запитвания: new inquiries by source with count, share and how many became a deal. */
export function Sources({ sources }: { sources: SourcesView }) {
  const t = useTranslations('Dashboard.report.sources');
  const format = useFormatter();
  const max = sources.rows[0]?.inquiries ?? 0;

  return (
    <ReportBlock id="report-sources" title={t('title')}>
      {sources.rows.length === 0 ? (
        <p className="text-body text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="space-y-3">
          {sources.rows.map((row) => (
            <BarRow
              key={row.sourceId ?? 'none'}
              label={row.sourceName ?? t('none')}
              ratio={max > 0 ? row.inquiries / max : 0}
              display={format.number(row.inquiries)}
              trailing={format.number(row.share, { style: 'percent' })}
              extra={row.becameDeal > 0 ? t('deals', { count: row.becameDeal }) : undefined}
            />
          ))}
        </ul>
      )}
    </ReportBlock>
  );
}
