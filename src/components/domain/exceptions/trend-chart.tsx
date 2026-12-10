import { useFormatter, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { Trend } from '@/domain/exceptions/trend';

const dayDate = (key: string) => new Date(`${key}T12:00:00Z`);

/**
 * "Последни 12 седмици" (spec item 19): one bar per agency week of the average open items per
 * snapshot day, the critical part shaded. Before seven snapshot days it says when it fills in.
 */
export function TrendChart({ trend }: { trend: Trend }) {
  const t = useTranslations('ExceptionsTrend');
  const format = useFormatter();
  const day = (key: string) => format.dateTime(dayDate(key), { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const figure = (value: number) => format.number(value, { maximumFractionDigits: 1 });
  const max = Math.max(...trend.weeks.map((w) => w.average ?? 0), 0);

  return (
    <section aria-labelledby="exceptions-trend" className="rounded-lg border border-border bg-card p-4" data-testid="exceptions-trend">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="exceptions-trend" className="text-section text-ink">{t('title')}</h2>
        {trend.filled && (
          <p className="flex items-center gap-3 text-small text-muted-foreground">
            <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-primary" />{t('legendOpen')}</span>
            <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-danger" />{t('legendCritical')}</span>
          </p>
        )}
      </div>
      {!trend.filled ? (
        <p className="text-small text-muted-foreground" data-testid="exceptions-trend-empty">
          {t('fillsFrom', { date: format.dateTime(dayDate(trend.fillsFrom), { day: 'numeric', month: 'long', timeZone: 'UTC' }) })}
        </p>
      ) : (
        <ol className="flex h-44 items-stretch gap-1 sm:gap-2" aria-label={t('title')}>
          {trend.weeks.map((w, index) => {
            const latest = index === trend.weeks.length - 1;
            const average = w.average ?? 0;
            const height = max > 0 && average > 0 ? Math.max(2, (average / max) * 100) : 0;
            const criticalShare = average > 0 ? ((w.critical ?? 0) / average) * 100 : 0;
            return (
              <li key={w.start} className="flex min-w-0 flex-1 flex-col items-center gap-1" data-testid="exceptions-trend-week">
                <span className={latest ? 'text-small tabular-nums text-ink' : 'hidden text-small tabular-nums text-ink sm:inline'} aria-hidden>{w.average === null ? '' : figure(average)}</span>
                <span className="flex w-full flex-1 items-end">
                  {w.average !== null && (
                    <span
                      className="flex w-full flex-col justify-end overflow-hidden rounded-t-sm bg-primary"
                      style={{ height: `${height}%`, minHeight: 2 }}
                      data-testid="exceptions-trend-bar"
                      data-average={average}
                      data-critical={w.critical ?? 0}
                    >
                      <span className="block w-full bg-danger" style={{ height: `${criticalShare}%` }} />
                    </span>
                  )}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'block h-4 w-full text-center text-label whitespace-nowrap',
                    latest ? 'font-medium text-ink' : 'text-muted-foreground',
                    // Below sm the 20 px slots fit a date for every third week only.
                    (trend.weeks.length - 1 - index) % 3 !== 0 && 'invisible sm:visible',
                  )}
                >
                  {day(w.start)}
                </span>
                <span className="sr-only">
                  {day(w.start)}
                  {': '}
                  {w.average === null ? t('noData') : t('item', { average: figure(average), critical: figure(w.critical ?? 0), days: w.days })}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {trend.filled && <p className="mt-2 text-small text-muted-foreground">{t('note')}</p>}
    </section>
  );
}
