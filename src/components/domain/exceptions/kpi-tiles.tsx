import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ExceptionTiles } from "@/domain/exceptions/view";

/**
 * Критични · Отворени · Отложени · Най-старо (spec rule 13, `exceptions.png`): they follow "Само
 * моите", not the kind chip. Two by two below 1024 px, as on the inquiry desk.
 */
export function KpiTiles({ tiles }: { tiles: ExceptionTiles }) {
  const t = useTranslations("ExceptionsPage.tiles");
  const format = useFormatter();
  const oldest = tiles.oldest;

  return (
    <section aria-label={t("label")} className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" data-testid="exception-tiles">
      <Tile label={t("critical")} value={format.number(tiles.critical)} sub={t("criticalSub")} alert={tiles.critical > 0} />
      <Tile label={t("open")} value={format.number(tiles.open)} sub={t("openSub", { count: tiles.openRules })} />
      <Tile
        label={t("snoozed")}
        value={format.number(tiles.snoozed)}
        sub={
          tiles.snoozedLatest
            ? t("snoozedSub", { date: format.dateTime(new Date(tiles.snoozedLatest), { day: "numeric", month: "long" }) })
            : t("snoozedNone")
        }
      />
      <Tile
        label={t("oldest")}
        value={oldest ? t("days", { count: oldest.days }) : "—"}
        sub={oldest ? (oldest.label ?? t("unknownCaller")) : t("oldestNone")}
      />
    </section>
  );
}

function Tile({ label, value, sub, alert = false }: { label: string; value: string; sub: string; alert?: boolean }) {
  return (
    <div
      className={cn("min-w-0 rounded-lg border px-4 py-3 lg:px-5 lg:py-4", alert ? "border-danger/40 bg-danger-soft" : "border-border bg-surface")}
      data-testid="exception-tile"
      data-alert={alert || undefined}
    >
      <p className="line-clamp-2 text-label uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 truncate text-title text-ink">{value}</p>
      <p className={cn("mt-1 truncate text-small", alert ? "text-danger" : "text-muted-foreground")}>{sub}</p>
    </div>
  );
}
