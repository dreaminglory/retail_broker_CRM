'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { ReportPeriod } from '@/domain/reports/periods';
import { reportHref } from './report-href';

const ALL = 'all';

/** Всички брокери + the active members (owner and manager only). Changing it navigates: the broker is in the URL. */
export function BrokerSelect({
  basePath,
  period,
  brokers,
  selected,
}: {
  basePath: string;
  period: ReportPeriod;
  brokers: readonly { id: string; name: string }[];
  selected: string | null;
}) {
  const t = useTranslations('Dashboard.report.broker');
  const router = useRouter();
  const label = (value: string | null) =>
    !value || value === ALL ? t('all') : (brokers.find((b) => b.id === value)?.name ?? t('all'));

  return (
    <Select
      value={selected ?? ALL}
      onValueChange={(value) => router.push(reportHref(basePath, period, value === ALL ? null : (value as string)))}
    >
      <SelectTrigger aria-label={t('label')} className="h-9 min-w-44">
        <SelectValue>{(value: string | null) => label(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t('all')}</SelectItem>
        {brokers.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {b.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
