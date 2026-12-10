import { useFormatter, useTranslations } from 'next-intl';
import type { WonMonthRow } from '@/domain/reports/types';
import { ReportBlock } from './report-block';

const monthDate = (key: string) => new Date(`${key}T12:00:00Z`);

/** Спечелени по месеци: 12 CSS bars of won value, the current month dark, each labelled with its count. */
export function WonByMonth({ months }: { months: readonly WonMonthRow[] }) {
  const t = useTranslations('Dashboard.report');
  const format = useFormatter();
  const money = (value: number) => format.number(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const max = Math.max(...months.map((m) => m.wonValue), 0);
  const hasWon = months.some((m) => m.wonCount > 0);
  const current = months[months.length - 1];

  const note = current
    ? t('wonByMonth.summary', {
        month: format.dateTime(monthDate(current.month), { month: 'long', timeZone: 'UTC' }),
        year: current.month.slice(0, 4),
        value: money(current.wonValue),
        count: current.wonCount,
      })
    : undefined;

  return (
    <ReportBlock id="report-won-by-month" title={t('wonByMonth.title')} note={note}>
      {!hasWon && <p className="mb-2 text-small text-muted-foreground">{t('wonByMonth.empty')}</p>}
      <ol className="flex h-48 items-stretch gap-1.5 sm:gap-2" aria-label={t('wonByMonth.title')}>
        {months.map((m, index) => {
          const latest = index === months.length - 1;
          const month = t(`months.${Number(m.month.slice(5, 7))}`);
          const height = max > 0 && m.wonValue > 0 ? Math.max(2, (m.wonValue / max) * 100) : 0;
          return (
            <li key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <span className="text-small tabular-nums text-ink" aria-hidden>{m.wonCount}</span>
              <span className="flex w-full flex-1 items-end">
                <span
                  className={latest ? 'w-full rounded-t-sm bg-ink' : 'w-full rounded-t-sm bg-primary'}
                  style={{ height: `${height}%`, minHeight: m.wonCount > 0 && height === 0 ? 2 : undefined }}
                  title={money(m.wonValue)}
                />
              </span>
              <span className="w-full truncate text-center text-label text-muted-foreground">
                {month}
                <span className="sr-only">: {t('wonByMonth.item', { count: m.wonCount, value: money(m.wonValue) })}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </ReportBlock>
  );
}
