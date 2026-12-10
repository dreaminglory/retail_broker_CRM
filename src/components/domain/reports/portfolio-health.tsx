import Link from 'next/link';
import { Clock, UserX } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { PortfolioHealth as Health } from '@/domain/reports/types';
import { cn } from '@/lib/utils';
import { ReportBlock } from './report-block';

/** A count in the pill's tone: amber when something needs attention, muted at zero. */
function Count({ value, label, href }: { value: number; label: string; href: string }) {
  const format = useFormatter();
  return (
    <Link
      href={href}
      aria-label={label}
      className={cn(
        'rounded-md px-2.5 py-1 text-body-strong tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        value > 0 ? 'bg-warning-soft text-warning-ink hover:bg-warning-soft/70' : 'bg-muted text-muted-foreground hover:bg-muted/70',
      )}
    >
      {format.number(value)}
    </Link>
  );
}

/**
 * Здраве на портфолиото: "Над 60 дни на пазара" and "Без отговорник" (properties · contacts), each
 * count opening the list filtered to exactly that set (AC-7). A broker (`ownMemberId`) sees their
 * own 60+ count only; the unowned counts come back null for them and the row is left out.
 */
export function PortfolioHealth({ health, ownMemberId }: { health: Health; ownMemberId: string | null }) {
  const t = useTranslations('Dashboard.report.health');
  const marketHref = ownMemberId ? `/properties?market=60&broker=${ownMemberId}` : '/properties?market=60';
  const unowned = health.unownedProperties !== null && health.unownedContacts !== null ? health : null;

  return (
    <ReportBlock id="report-health" title={t('title')}>
      <ul className="divide-y divide-border">
        <li className="flex items-center gap-3 py-3 first:pt-0">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground">
            <Clock className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body-strong text-ink">{t('onMarket.title')}</span>
            <span className="block text-small text-muted-foreground">{t('onMarket.hint')}</span>
          </span>
          <Count value={health.onMarket60} label={t('onMarket.open', { count: health.onMarket60 })} href={marketHref} />
        </li>
        {unowned && (
          <li className="flex items-center gap-3 py-3 last:pb-0">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground">
              <UserX className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-body-strong text-ink">{t('unowned.title')}</span>
              <span className="block text-small text-muted-foreground">{t('unowned.hint')}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <Count value={unowned.unownedProperties ?? 0} label={t('unowned.properties', { count: unowned.unownedProperties ?? 0 })} href="/properties?broker=none" />
              <span aria-hidden className="text-muted-foreground">·</span>
              <Count value={unowned.unownedContacts ?? 0} label={t('unowned.contacts', { count: unowned.unownedContacts ?? 0 })} href="/contacts?broker=none" />
            </span>
          </li>
        )}
      </ul>
    </ReportBlock>
  );
}
