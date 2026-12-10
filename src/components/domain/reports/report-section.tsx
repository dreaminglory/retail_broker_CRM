import { useFormatter, useTranslations } from 'next-intl';
import type { DashboardData, PortfolioHealth as Health, WorkloadRow } from '@/domain/reports/types';
import { BrokerSelect } from './broker-select';
import { waitParts } from '@/domain/reports/wait';
import { Funnel } from './funnel';
import { KpiTile } from './kpi-tile';
import { PeriodSwitch } from './period-switch';
import { PortfolioHealth } from './portfolio-health';
import { Sources } from './sources';
import { usePeriodLabels } from './use-period-labels';
import { WonByMonth } from './won-by-month';
import { Workload } from './workload';

const BASE_PATH = '/dashboard';

export type ReportSectionProps = {
  data: DashboardData;
  /** Active members for the broker select; null for a broker (their own figures, no select). */
  brokers: readonly { id: string; name: string }[] | null;
  selectedBroker: string | null;
  /** The portfolio health counts (agency-wide for owner/manager, a broker's own 60+ count). */
  health: Health;
  /** Натовареност днес: every active member for owner/manager, the caller's own row for a broker. */
  workload: readonly WorkloadRow[];
  /** The signed-in broker's id; null for owner/manager. Scopes the health links to their own properties. */
  ownMemberId: string | null;
};

/** The real-figures part of Табло: header, five tiles, won by month, funnel, sources. */
export function ReportSection({ data, brokers, selectedBroker, health, workload, ownMemberId }: ReportSectionProps) {
  const t = useTranslations('Dashboard.report');
  const format = useFormatter();
  const { period, span, comparison, tiles } = data;

  const { subtitle, compareLabel } = usePeriodLabels(period, span, comparison);

  const money = (value: number) => format.number(value, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const speed = tiles.speed.value === null ? t('noData') : (() => {
    const { key, values } = waitParts(tiles.speed.value);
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
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_1fr_1fr]">
        <Sources sources={data.sources} />
        <PortfolioHealth health={health} ownMemberId={ownMemberId} />
        <Workload rows={workload} isManager={brokers !== null} />
      </div>
    </section>
  );
}
