import { useFormatter, useTranslations } from 'next-intl';
import type { DateSpan, ReportPeriod } from '@/domain/reports/periods';

const dayDate = (key: string) => new Date(`${key}T12:00:00Z`);

/**
 * The period's subtitle ("Ноември 2026 · към 23 ное · спрямо октомври") and the comparison's name,
 * shared by Табло and Отчети. Messages live under `Dashboard.report`.
 */
export function usePeriodLabels(period: ReportPeriod, span: DateSpan, comparison: DateSpan) {
  const t = useTranslations('Dashboard.report');
  const format = useFormatter();

  const dateOf = (key: string, options: { day?: 'numeric'; month?: 'long' | 'short'; year?: 'numeric' }) =>
    format.dateTime(dayDate(key), { ...options, timeZone: 'UTC' });
  const shortDate = (key: string) =>
    t('shortDate', { day: Number(key.slice(8, 10)), month: t(`months.${Number(key.slice(5, 7))}`) });
  const periodName = (p: ReportPeriod, s: DateSpan) => {
    switch (p) {
      case 'week':
        return t('subtitle.week', { from: shortDate(s.from), to: shortDate(s.to) });
      case 'month':
        return t('subtitle.month', { month: dateOf(s.from, { month: 'long' }), year: s.from.slice(0, 4) });
      case 'quarter':
        return t('subtitle.quarter', {
          quarter: Math.floor((Number(s.from.slice(5, 7)) - 1) / 3) + 1,
          year: s.from.slice(0, 4),
        });
      case 'year':
        return s.from.slice(0, 4);
    }
  };
  const compareLabel = period === 'month' ? dateOf(comparison.from, { month: 'long' }) : t(`compare.${period}`);
  const subtitle = [
    periodName(period, span),
    t('subtitle.to', { date: shortDate(span.to) }),
    t('subtitle.against', { label: compareLabel }),
  ].join(' · ');

  return { subtitle, compareLabel };
}
