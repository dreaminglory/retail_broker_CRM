import Link from 'next/link';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  BROKER_SORT_COLUMNS,
  DEFAULT_BROKER_SORT,
  type BrokerRow,
  type BrokerSortColumn,
  type BrokerTableData,
} from '@/domain/reports/broker-table';
import type { DateSpan, ReportPeriod } from '@/domain/reports/periods';
import { initials } from '@/lib/initials';
import { cn } from '@/lib/utils';
import { waitParts } from '@/domain/reports/wait';
import { reportHref } from './report-href';
import { usePeriodLabels } from './use-period-labels';

const BASE_PATH = '/reports';

/** Lower is better for the reply time, so its first click puts the fastest first. */
const firstDirection = (column: BrokerSortColumn) => (column === 'speed' ? 'asc' : 'desc');

export type BrokerTableProps = {
  data: BrokerTableData;
  period: ReportPeriod;
  span: DateSpan;
  comparison: DateSpan;
  /** The signed-in broker's own row (broker view): marked and shown with the previous period. */
  ownMemberId: string | null;
};

/**
 * Показатели на екипа (reports.png's lower card): the agency total first, then one row per member.
 * Column headers are links (`?sort=&dir=`), so the page stays a Server Component. A sort is not a
 * ranking: no rank numbers. A broker's rows carry the previous period beneath each figure.
 */
export function BrokerTable({ data, period, span, comparison, ownMemberId }: BrokerTableProps) {
  const t = useTranslations('Reports');
  const tr = useTranslations('Dashboard.report');
  const format = useFormatter();
  const { sort, previous } = data;
  const { compareLabel } = usePeriodLabels(period, span, comparison);

  const money = (value: number) => format.number(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const percent = (value: number | null) =>
    value === null ? tr('noData') : format.number(value, { style: 'percent', maximumFractionDigits: 1 });
  const speed = (seconds: number | null) => {
    if (seconds === null) return tr('noData');
    const { key, values } = waitParts(seconds);
    return tr(`duration.${key}`, values);
  };

  const cells: Record<BrokerSortColumn, (row: BrokerRow) => string> = {
    won: (r) => format.number(r.wonCount),
    value: (r) => money(r.wonValue),
    newDeals: (r) => format.number(r.newDeals),
    calls: (r) => format.number(r.calls),
    viewings: (r) => format.number(r.viewingsDone),
    speed: (r) => speed(r.medianSpeedSeconds),
    winRate: (r) => percent(r.winRate),
  };

  const headerHref = (column: BrokerSortColumn) => {
    const dir = column === sort.sort ? (sort.dir === 'asc' ? 'desc' : 'asc') : firstDirection(column);
    const isDefault = column === DEFAULT_BROKER_SORT.sort && dir === DEFAULT_BROKER_SORT.dir;
    return reportHref(BASE_PATH, period, null, isDefault ? {} : { sort: column, dir });
  };

  const renderRow = (row: BrokerRow, prev: BrokerRow | null) => {
    const own = !row.isTotal && row.memberId !== null && row.memberId === ownMemberId;
    const name = row.isTotal ? t('total') : (row.name ?? '');
    return (
      <tr
        key={row.memberId ?? 'total'}
        className={cn('border-b border-border last:border-b-0', row.isTotal && 'bg-muted/50 font-semibold', own && 'bg-info-soft')}
      >
        <th scope="row" className="px-4 py-3 text-left font-[inherit]">
          <span className="flex items-center gap-2">
            {!row.isTotal && (
              <Avatar size="sm" aria-hidden>
                <AvatarFallback>{initials(name)}</AvatarFallback>
              </Avatar>
            )}
            <span>
              <span className="block">{name}</span>
              {prev && <span className="block text-small font-normal text-muted-foreground">{t('previous', { label: compareLabel })}</span>}
            </span>
          </span>
        </th>
        {BROKER_SORT_COLUMNS.map((column) => (
          <td key={column} className={cn('px-4 py-3 text-right', column === sort.sort && 'bg-highlight/40')}>
            {cells[column](row)}
            {column === 'value' && row.wonWithoutValue > 0 && (
              <span className="block text-small font-normal text-muted-foreground">{tr('withoutValue', { count: row.wonWithoutValue })}</span>
            )}
            {prev && <span className="block text-small font-normal text-muted-foreground">{cells[column](prev)}</span>}
          </td>
        ))}
      </tr>
    );
  };

  return (
    <section aria-labelledby="reports-table" className="rounded-lg border border-border bg-card" data-print-area>
      <div className="flex flex-wrap items-baseline justify-between gap-2 p-4">
        <h2 id="reports-table" className="text-section text-ink">{t('tableTitle')}</h2>
        <p className="text-small text-muted-foreground" data-print-hide>{t('tableNote')}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-body">
          <thead>
            <tr className="border-y border-border text-left text-label uppercase text-muted-foreground">
              <th scope="col" className="px-4 py-2 font-semibold">{t('columns.broker')}</th>
              {BROKER_SORT_COLUMNS.map((column) => {
                const active = column === sort.sort;
                return (
                  <th
                    key={column}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cn('px-4 py-2 text-right font-semibold', active && 'bg-highlight/40 text-ink')}
                  >
                    <Link
                      href={headerHref(column)}
                      className="inline-flex items-center justify-end gap-1 hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      {t(`columns.${column}`)}
                      {active && (sort.dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
                    </Link>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {renderRow(data.total, previous?.total ?? null)}
            {data.rows.map((row) => renderRow(row, previous && row.memberId ? (previous.byMember[row.memberId] ?? null) : null))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
