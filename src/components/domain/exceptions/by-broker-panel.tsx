import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/initials";
import type { BrokerRow } from "@/domain/exceptions/view";
import { exceptionsHref, type KindFilter } from "./filter-chips";

/**
 * "По брокер" (spec rule 16, `exceptions.png`): one row per member with open items, most first,
 * with a bar and the count; "Без отговорник" last. A row links to `?broker=<id>`, the selected one
 * back to all. Follows "Само моите" and keeps the kind chip.
 */
export function ByBrokerPanel({
  rows,
  selected,
  kind,
  mine,
}: {
  rows: BrokerRow[];
  selected: string | null;
  kind: KindFilter;
  mine: boolean;
}) {
  const t = useTranslations("ExceptionsPage.byBroker");
  const format = useFormatter();
  const max = Math.max(1, ...rows.map((row) => row.count));

  return (
    <section aria-labelledby="by-broker-title" className="rounded-lg border border-border bg-surface" data-testid="by-broker">
      <h2 id="by-broker-title" className="border-b border-border px-5 py-4 text-section text-ink">
        {t("title")}
      </h2>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-center text-body text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((row) => {
            const active = row.id === selected;
            const name = row.name ?? t("noOwner");
            return (
              <li key={row.id}>
                <Link
                  href={exceptionsHref({ kind, mine, broker: active ? null : row.id })}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex items-center gap-3 px-5 py-3 text-body transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50",
                    active ? "bg-accent" : "hover:bg-muted/60"
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-primary"
                  >
                    {row.name ? initials(row.name) : "?"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate", active ? "font-semibold text-primary" : "text-ink")}>{name}</span>
                    {row.deactivated && <span className="block text-xs text-muted-foreground">{t("deactivated")}</span>}
                  </span>
                  <span aria-hidden className="hidden h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted sm:block">
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${(row.count / max) * 100}%` }} />
                  </span>
                  <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-ink">{format.number(row.count)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** "Как работи": what thresholds, severity and snooze do (spec Screens, Exceptions). */
export function HowItWorks() {
  const t = useTranslations("ExceptionsPage.howItWorks");
  return (
    <aside className="rounded-lg border border-primary/30 bg-accent px-5 py-4 text-small text-ink">
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="mt-1 text-muted-foreground">{t("body")}</p>
    </aside>
  );
}
