import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import type { WorkloadRow } from '@/domain/reports/types';
import { initials } from '@/lib/initials';
import { cn } from '@/lib/utils';
import { ReportBlock } from './report-block';

function Figure({ value, label, tone }: { value: number; label: string; tone?: 'overdue' | 'due' | 'risk' }) {
  const format = useFormatter();
  return (
    <span className="flex items-baseline gap-1">
      <span
        className={cn(
          'tabular-nums',
          value > 0 && tone === 'overdue' && 'font-semibold text-overdue',
          value > 0 && tone === 'due' && 'font-semibold text-due-ink',
          value > 0 && tone === 'risk' && 'font-semibold text-at-risk-ink',
          value === 0 && 'text-muted-foreground',
        )}
      >
        {format.number(value)}
      </span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

/**
 * Натовареност днес: per active member, the tasks due today, the overdue ones and the deals with no
 * next action, counted as Today counts them. An owner or manager's row opens Today's agency scope
 * for that member; a broker's single row opens their own Today.
 */
export function Workload({ rows, isManager }: { rows: readonly WorkloadRow[]; isManager: boolean }) {
  const t = useTranslations('Dashboard.report.workload');

  return (
    <ReportBlock id="report-workload" title={t('title')} note={isManager ? t('members', { count: rows.length }) : undefined}>
      {rows.length === 0 ? (
        <p className="text-body text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="-mx-2 divide-y divide-border">
          {rows.map((row) => (
            <li key={row.memberId}>
              <Link
                href={isManager ? `/today?scope=agency&broker=${row.memberId}` : '/today'}
                className="flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Avatar size="sm" aria-hidden>
                  <AvatarFallback>{initials(row.name)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body-strong text-ink">{row.name}</span>
                  <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-small">
                    <Figure value={row.dueToday} label={t('dueToday')} tone="due" />
                    <Figure value={row.overdue} label={t('overdue')} tone="overdue" />
                    <Figure value={row.noNextAction} label={t('noNextAction')} tone="risk" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ReportBlock>
  );
}
