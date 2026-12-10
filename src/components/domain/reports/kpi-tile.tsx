import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { Delta } from '@/domain/reports/periods';
import { cn } from '@/lib/utils';

const TONE = { good: 'text-success', bad: 'text-danger', neutral: 'text-muted-foreground' } as const;

/** "↑ 12% спрямо октомври": arrow and size of the change; "—" when there is nothing to compare. */
export function DeltaLine({ delta, compareLabel }: { delta: Delta; compareLabel: string }) {
  const t = useTranslations('Dashboard.report.delta');
  const format = useFormatter();

  if (delta.kind === 'none') {
    return (
      <p className="text-small text-muted-foreground">{t('none', { label: compareLabel })}</p>
    );
  }

  const Icon = delta.direction === 'up' ? ArrowUp : delta.direction === 'down' ? ArrowDown : Minus;
  const size = Math.abs(delta.value);
  const text =
    delta.direction === 'flat'
      ? t('flat', { label: compareLabel })
      : t('change', {
          value: delta.kind === 'percent' ? format.number(size / 100, { style: 'percent' }) : format.number(size),
          label: compareLabel,
        });

  return (
    <p className={cn('flex items-center gap-1 text-small', TONE[delta.tone])}>
      <Icon className="size-3.5" aria-hidden />
      {delta.direction !== 'flat' && <span className="sr-only">{t(delta.direction)}</span>}
      {text}
    </p>
  );
}

/** A Табло KPI tile (dashboard.png): small label, large figure, change against the comparison, optional note. */
export function KpiTile({
  label,
  value,
  delta,
  compareLabel,
  note,
}: {
  label: string;
  value: ReactNode;
  delta: Delta;
  compareLabel: string;
  note?: string | null;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-label uppercase text-muted-foreground">{label}</p>
      <p className="mt-2 text-num-lg tabular-nums text-ink">{value}</p>
      <div className="mt-1.5 space-y-0.5">
        <DeltaLine delta={delta} compareLabel={compareLabel} />
        {note && <p className="text-small text-muted-foreground">{note}</p>}
      </div>
    </div>
  );
}
