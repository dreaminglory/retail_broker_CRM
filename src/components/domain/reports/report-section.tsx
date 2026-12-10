import { useFormatter, useTranslations } from 'next-intl';
import type { DateSpan, ReportPeriod } from '@/domain/reports/periods';
import type { DashboardData } from '@/domain/reports/types';
import { BrokerSelect } from './broker-select';
import { durationParts } from './duration';
import { Funnel } from './funnel';
import { KpiTile } from './kpi-tile';
import { PeriodSwitch } from './period-switch';
import { Sources } from './sources';
import { WonByMonth } from './won-by-month';

const BASE_PATH = '/dashboard';
const dayDate = (key: string) => new Date(`${key}T12:00:00Z`);

export type ReportSectionProps = {
  data: DashboardData;
  /** Active members for the broker select; null for a broker (their own figures, no select). */
  brokers: readonly { id: string; name: string }[] | null;
  selectedBroker: string | null;
};

/** The real-figures part of Табло: header, five tiles, won by month, funnel, sources. */
export function ReportSection({ data, brokers, selectedBroker }: ReportSectionProps) {
  const t = useTranslations('Dashboard.report');
  const format = useFormatter();
  const { period, span, comparison, tiles } = data;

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

  const money = (value: number) => format.number(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const speed = tiles.speed.value === null ? t('noData') : (() => {
    const { key, values } = durationParts(tiles.speed.value);
    return t(`duration.${key}`, values);
  })();

  return (
    <section aria-labelledby="dashboard-report" className="mt-8">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="dashboard-report" className="text-section text-ink">{brokers ? t('titleAgency') : t('titleMine')}</h2>
          <p className="mt-0.5 text-small text-muted-foreground first-letter:uppercase">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodSwitch basePath={BASE_PATH} period={period} broker={selectedBroker} />
          {brokers && <BrokerSelect basePath={BASE_PATH} period={period} brokers={brokers} selected={selectedBroker} />}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 lg:gap-4">
        <KpiTile label={t('tiles.won')} value={format.number(tiles.won.value ?? 0)} delta={tiles.won.delta} compareLabel={compareLabel} />
        <KpiTile
          label={t('tiles.wonValue')}
          value={money(tiles.wonValue.value ?? 0)}
          delta={tiles.wonValue.delta}
          compareLabel={compareLabel}
          note={tiles.wonValue.withoutValue > 0 ? t('withoutValue', { count: tiles.wonValue.withoutValue }) : null}
        />
        <KpiTile label={t('tiles.newInquiries')} value={format.number(tiles.newInquiries.value ?? 0)} delta={tiles.newInquiries.delta} compareLabel={compareLabel} />
        <KpiTile label={t('tiles.viewings')} value={format.number(tiles.viewings.value ?? 0)} delta={tiles.viewings.delta} compareLabel={compareLabel} />
        <KpiTile
          label={t('tiles.speed')}
          value={speed}
          delta={tiles.speed.delta}
          compareLabel={compareLabel}
          note={tiles.speed.uncontacted > 0 ? t('uncontacted', { count: tiles.speed.uncontacted }) : null}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[3fr_2fr]">
        <WonByMonth months={data.wonByMonth} />
        <Funnel funnel={data.funnel} />
      </div>
      <div className="mt-4 grid gap-4">
        <Sources sources={data.sources} />
      </div>
    </section>
  );
}
