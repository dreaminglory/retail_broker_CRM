"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { EXCEPTION_KINDS, type ExceptionKind, type ExceptionsView } from "@/domain/exceptions/view";

export type KindFilter = "all" | ExceptionKind;

/** The Exceptions URL for a set of filters; the defaults stay out of it. */
export function exceptionsHref({ kind, mine, broker = null }: { kind: KindFilter; mine: boolean; broker?: string | null }): string {
  const params = new URLSearchParams();
  if (kind !== "all") params.set("kind", kind);
  if (mine) params.set("mine", "1");
  if (broker) params.set("broker", broker);
  const query = params.toString();
  return query ? `/exceptions?${query}` : "/exceptions";
}

/**
 * A link shown as a checkbox answers Space as a checkbox does; Enter already follows the link.
 * Without this, Space scrolls the page.
 */
export function toggleOnSpace(event: { key: string; preventDefault: () => void; currentTarget: { click: () => void } }): void {
  if (event.key !== " ") return;
  event.preventDefault();
  event.currentTarget.click();
}

/**
 * Всички · Сделки · Запитвания · Задачи · Имоти with counts (spec rule 14, `exceptions.png`): a
 * zero chip is hidden unless selected; "Само моите" (rule 15) at the end as a link-checkbox.
 */
export function FilterChips({
  chips,
  kind,
  mine,
  broker = null,
}: {
  chips: ExceptionsView["chips"];
  kind: KindFilter;
  mine: boolean;
  /** The by-broker row in force: the chips keep it. */
  broker?: string | null;
}) {
  const t = useTranslations("ExceptionsPage.filters");
  const shown = (["all", ...EXCEPTION_KINDS] as const).filter((k) => k === "all" || k === kind || chips[k] > 0);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label={t("label")} className="no-scrollbar -mx-4 max-w-[100vw] overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-2">
          {shown.map((k) => {
            const active = k === kind;
            return (
              <li key={k}>
                <Link
                  href={exceptionsHref({ kind: k, mine, broker })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-1.5 text-body transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active ? "border-ink bg-ink font-semibold text-surface" : "border-border bg-surface text-ink hover:border-ink/40"
                  )}
                >
                  <span>{t(k)}</span>
                  <span className={cn("tabular-nums", active ? "text-surface/80" : "text-muted-foreground")}>{chips[k]}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Link
        href={exceptionsHref({ kind, mine: !mine, broker })}
        role="checkbox"
        aria-checked={mine}
        onKeyDown={toggleOnSpace}
        className="inline-flex items-center gap-2 rounded-md text-body text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span
          aria-hidden
          className={cn(
            "flex size-4 items-center justify-center rounded-[4px] border",
            mine ? "border-primary bg-primary text-on-primary" : "border-input bg-surface"
          )}
        >
          {mine && <Check className="size-3" />}
        </span>
        {t("mine")}
      </Link>
    </div>
  );
}
